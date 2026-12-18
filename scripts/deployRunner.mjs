/**
 * deployRunner — subprocess execution for the deployment gate.
 *
 * The Windows problem, and why this module does not have it
 * ---------------------------------------------------------
 * npm and the Firebase CLI ship on Windows as `.cmd` shims. Node has refused
 * to spawn `.bat`/`.cmd` without a shell since the CVE-2024-27980 fix, so
 * "resolve npm.cmd" and "never use shell: true" cannot both hold — proven:
 * `execFileSync("npm.cmd", ["--version"], {shell:false})` fails EINVAL.
 *
 * The way out is to stop launching the shims. Both CLIs are JavaScript
 * programs, so they run under the Node binary already executing this file:
 *
 *     node <npm-cli.js>      --prefix functions ci
 *     node <firebase-cli.js> --version
 *
 * That satisfies every constraint at once — no shell, no interpolation, argv
 * arrays, identical on Windows and Linux, and timeouts we control.
 *
 * Where a shell still legitimately appears
 * ----------------------------------------
 * This module creates no shell command. npm itself may use one to run the
 * scripts declared in `package.json`; those are constant, versioned strings
 * with no user data or secret interpolated into them. `test:rules` nests a
 * command that way and is audited as such.
 *
 * Timeouts, and why this runner is asynchronous
 * ---------------------------------------------
 * Measured on Windows, a descendant's fate depends on how it was started:
 *
 *   detached: false → dies with the parent (libuv puts it in a job object)
 *   detached: true  → SURVIVES
 *
 * The second case is the one that left a Firestore emulator holding port 8080
 * after the run that started it had gone. Reaching it requires killing the
 * tree while the parent is still alive: once the parent is dead the tree is
 * no longer enumerable and `taskkill /T` reports "process not found".
 *
 * `spawnSync`'s own timeout kills the direct child before we regain control,
 * so it can never satisfy that. Hence `spawn` plus our own timer, which fires
 * on a LIVE process — the reason `runCommand` returns a promise.
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** Maximum bytes of captured output surfaced in a failure. */
export const MAX_OUTPUT_BYTES = 4000;

/**
 * Maximum stdout returned to a caller, whole. Callers parse it (Functions
 * inventory, SDK config, git), so a tail would be a corrupt document: past
 * this bound the command is refused instead. 16 MiB is ~190× the staging
 * Functions inventory measured on 2026-09-26 (86,016 characters).
 */
export const MAX_STDOUT_BYTES = 16 * 1024 * 1024;

/**
 * Trims captured output to the tail, which is where most failures explain
 * themselves. `alreadyDropped` counts what was discarded before `text` was
 * assembled (the runner keeps only a tail in memory). The count is close to
 * the real one, not exact: `alreadyDropped` is measured on raw output and the
 * cut on redacted output, so a redaction shifts it by its length difference.
 */
export function boundOutput(text, max = MAX_OUTPUT_BYTES, alreadyDropped = 0) {
  const s = String(text ?? "");
  const cut = Math.max(0, s.length - max);
  const omitted = cut + Math.max(0, alreadyDropped);
  if (omitted === 0) return s;
  return `… [${omitted} characters omitted] …\n` + s.slice(cut);
}

/** Maximum characters of failing-test lines surfaced ahead of the tail. */
export const MAX_FAILURE_EXCERPT = 4000;

/**
 * Keeps, from a stream read chunk by chunk, every TAP `not ok` line and the
 * few lines after it (location, error), within a fixed budget. A failing test
 * reports in the MIDDLE of node --test's output and the closing summary does
 * not repeat it, so the tail alone never names it (first Linux run of
 * deploy.yml, 18/12/2026: "fail 2", no names).
 */
export function createFailureCollector({ context = 12, max = MAX_FAILURE_EXCERPT } = {}) {
  if (!(max < 8192)) throw new RangeError("createFailureCollector: max must stay below the 8192-character line cap");
  let rest = "";
  let pending = 0;
  let size = 0;
  let dropped = 0;
  const kept = [];
  const line = (l) => {
    const take = /^\s*not ok\b/.test(l) ? ((pending = context), true) : pending > 0 ? (pending--, true) : false;
    if (!take) return;
    if (size + l.length + 1 > max) { dropped++; return; }
    kept.push(l);
    size += l.length + 1;
  };
  return {
    write(chunk) {
      const parts = (rest + chunk).split(/\r?\n/);
      // One endless line must not grow memory. A line cut here is at least
      // 8192 characters, more than `max` (enforced below), so it is never
      // kept half: a truncated secret cannot reach the excerpt.
      rest = parts.pop().slice(-8192);
      for (const l of parts) line(l);
    },
    text() {
      if (rest) { line(rest); rest = ""; }
      if (!kept.length) return "";
      return kept.join("\n") + (dropped ? `\n… [${dropped} more lines omitted]` : "");
    },
  };
}

function refuse(code, message) {
  return { ok: false, code, message };
}

// ---------------------------------------------------------------------------
// Runtime resolution
// ---------------------------------------------------------------------------

const JS_ENTRY = /\.(c?js|mjs)$/i;

/**
 * REQ-B-EXEC-01 — locates npm's own JavaScript entry point.
 *
 * `npm_execpath` is set by npm when it runs a script, and points at the real
 * `npm-cli.js` whatever the installation layout (nvm, volta, Corepack, a
 * plain install). Nothing is reconstructed by hand: guessing a path is how a
 * tool works on one machine and not the next.
 *
 * Its absence means the script was launched directly rather than through
 * `npm run deploy`, bypassing the expected bootstrap — refused
 * rather than worked around.
 */
export function resolveNpmRuntime(env = process.env, exists = fs.existsSync) {
  const raw = env?.npm_execpath;
  if (!raw) {
    return refuse(
      "NPM_RUNTIME_UNRESOLVED",
      "npm_execpath is not set, which means this script was not launched " +
        "through npm. Run `npm run deploy -- <phase> --project=…` so " +
        "the npm runtime is resolved by npm itself rather than guessed."
    );
  }
  if (!path.isAbsolute(raw)) {
    return refuse(
      "NPM_RUNTIME_UNRESOLVED",
      `npm_execpath is not absolute (${raw}); refusing to resolve it against ` +
        `an ambient working directory.`
    );
  }
  if (!JS_ENTRY.test(raw)) {
    return refuse(
      "NPM_RUNTIME_UNRESOLVED",
      `npm_execpath points at ${raw}, which is not a JavaScript entry point. ` +
        `A .cmd or .bat shim cannot be run without a shell.`
    );
  }
  if (!exists(raw)) {
    return refuse("NPM_RUNTIME_UNRESOLVED", `npm_execpath points at ${raw}, which does not exist.`);
  }
  return { ok: true, npmCli: raw };
}

/**
 * REQ-B-EXEC-02 / REQ-DEP-ISO-01 — locates the Firebase CLI inside the
 * repository's own locked dependencies.
 *
 * Two separate reasons constrain where it may live:
 *
 * A globally installed CLI is invisible to the lockfile, so two machines
 * could deploy the same commit through different Firebase versions and
 * neither could tell. Hence: local only.
 *
 * And it must NOT live in `functions`. Installing it there was measured to
 * re-resolve the runtime graph that ships to Cloud Functions — protobufjs
 * 7.5.4 → 7.6.5 plus seven other packages, one dropped — meaning an upgrade
 * of the delivery tool would silently change deployed code. Hence:
 * `tools/deploy`, which has its own lockfile and is never uploaded.
 *
 * Resolution happens AFTER `npm ci`, never before — refusing at bootstrap
 * would reject a perfectly good checkout for not yet having installed.
 */
export function resolveFirebaseCli(
  toolsDir,
  { exists = fs.existsSync, readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8")) } = {}
) {
  const pkgDir = path.join(toolsDir, "node_modules", "firebase-tools");
  const pkgJson = path.join(pkgDir, "package.json");
  if (!exists(pkgJson)) {
    return refuse(
      "FIREBASE_CLI_NOT_LOCAL",
      `firebase-tools is not installed under ${path.relative(process.cwd(), pkgDir)}. ` +
        `Run \`npm ci --prefix tools/deploy\`. A global CLI is not accepted: it ` +
        `is absent from the lockfile, so the version used to deploy a commit ` +
        `would differ between machines. It must not be installed under ` +
        `functions/ either — that would couple the delivery tool to the ` +
        `dependency graph shipped to Cloud Functions.`
    );
  }
  let manifest;
  try {
    manifest = readJson(pkgJson);
  } catch (e) {
    return refuse("FIREBASE_CLI_UNREADABLE", `firebase-tools package.json is unreadable: ${e.message}`);
  }
  const rel = manifest?.bin?.firebase ?? manifest?.main;
  if (!rel) {
    return refuse("FIREBASE_CLI_UNREADABLE", "firebase-tools declares no bin/firebase entry point.");
  }
  const entry = path.join(pkgDir, rel);
  if (!exists(entry)) {
    return refuse("FIREBASE_CLI_UNREADABLE", `firebase-tools entry point ${rel} does not exist.`);
  }
  return { ok: true, firebaseCli: entry, version: manifest.version ?? null };
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

/**
 * Terminates a LIVE process and its descendants.
 *
 * Must be called while the target still exists: once it is gone, Windows can
 * no longer enumerate the tree and a detached descendant becomes unreachable.
 *
 * `taskkill` is a real executable and a POSIX group kill is a syscall, so no
 * shell is involved either way.
 */
export function killTree(pid, platform = process.platform, sync = spawnSync) {
  if (!pid) return;
  try {
    if (platform === "win32") {
      sync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      // The child was made a group leader below, so the negative pid reaches
      // every descendant that has not deliberately started its own session.
      // A descendant that calls setsid (spawn with detached: true) is NOT
      // reached: accepted limit (André, 18/12/2026). It can make a run fail
      // (e.g. firebase-tools spawns the emulator detached, which then keeps
      // its port), and if it inherited the child's stdout/stderr it holds the
      // pipes open, so runCommand's verdict waits for it, bounded only by the
      // job's timeout-minutes. The CI runner is discarded after the job; a
      // local preflight on Linux or macOS is not covered by that argument.
      process.kill(-pid, "SIGKILL");
    }
  } catch {
    // Best effort: the tree may already be gone.
  }
}

/**
 * Runs a command and resolves to a verdict rather than throwing.
 *
 * Asynchronous by necessity, not by taste: see the module header. The timer
 * has to fire while the process is still alive for the tree kill to reach a
 * detached descendant.
 *
 * @param redact applied to captured output AND to the displayed command line —
 *               a failing `--dart-define=STAGING_API_KEY=…` would otherwise
 *               print the key in the message meant to report it safely.
 */
export function runCommand(
  cmd,
  args,
  {
    cwd,
    env,
    timeoutMs = 300_000,
    redact = (x) => x,
    platform = process.platform,
    maxStdoutBytes = MAX_STDOUT_BYTES,
  } = {}
) {
  if (!Array.isArray(args)) {
    throw new TypeError("runCommand: args must be an array — never a joined string.");
  }
  const shown = redact(`${cmd} ${args.join(" ")}`);

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, {
        cwd,
        env,
        shell: false, // never; see the module header
        stdio: ["ignore", "pipe", "pipe"],
        // POSIX: make the child a process-group leader so a timeout can
        // signal the whole group. On Windows libuv's job object already
        // cascades to attached children, and `taskkill /T` covers the rest.
        detached: platform !== "win32",
      });
    } catch (e) {
      return resolve(refuse("COMMAND_UNRUNNABLE", `\`${shown}\` could not be started: ${e.message}`));
    }

    // Two different jobs, two different buffers. The DISPLAY keeps only a
    // tail of each stream: a runaway log must not exhaust memory before it
    // gets the chance to be truncated for display. The RESULT keeps stdout
    // whole, as raw bytes decoded once at the end (a chunk may split a UTF-8
    // character), up to `maxStdoutBytes`; past that it is dropped and the
    // command refused, because a caller would parse a tail as a document.
    const CAP = MAX_OUTPUT_BYTES * 4;
    let outTail = "";
    let err = "";
    const outChunks = [];
    let outBytes = 0;
    let outOverflow = false;
    // Characters discarded from the display tails, so the omission count is
    // the real one, and the failing-test lines, kept apart because they sit
    // in the middle of the output (see createFailureCollector).
    let tailDropped = 0;
    const keepTail = (s) => {
      if (s.length <= CAP) return s;
      tailDropped += s.length - CAP;
      return s.slice(-CAP);
    };
    const outFailures = createFailureCollector();
    const errFailures = createFailureCollector();
    child.stdout.on("data", (d) => {
      outTail = keepTail(outTail + d);
      outFailures.write(String(d));
      if (outOverflow) return;
      outBytes += d.length;
      if (outBytes > maxStdoutBytes) {
        outOverflow = true;
        outChunks.length = 0; // release what was held; it can no longer be returned
        return;
      }
      outChunks.push(d);
    });
    child.stderr.on("data", (d) => {
      err = keepTail(err + d);
      errFailures.write(String(d));
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid, platform); // while it is still alive — the point
    }, timeoutMs);

    // Applied to the redacted text: a failing line may quote a secret.
    const failureExcerpt = () => {
      // One budget for both streams, so the message stays near
      // MAX_FAILURE_EXCERPT + MAX_OUTPUT_BYTES whatever each stream printed.
      let f = [outFailures.text(), errFailures.text()].filter(Boolean).join("\n");
      if (f.length > MAX_FAILURE_EXCERPT) {
        f = f.slice(0, f.lastIndexOf("\n", MAX_FAILURE_EXCERPT) + 1 || MAX_FAILURE_EXCERPT) +
          "… [failing-test lines truncated]";
      }
      return f ? `failing tests (from the full output):\n${redact(f)}\n\n--- tail of the output ---\n` : "";
    };

    const settle = (verdict) => {
      clearTimeout(timer);
      resolve(verdict);
    };

    child.on("error", (e) =>
      settle(refuse("COMMAND_UNRUNNABLE", `\`${shown}\` could not be started: ${e.message}`))
    );

    child.on("close", (status) => {
      const captured = boundOutput(redact(outTail + err), MAX_OUTPUT_BYTES, tailDropped);
      if (timedOut) {
        return settle({
          ok: false,
          code: "COMMAND_TIMEOUT",
          command: shown,
          timedOut: true,
          message: `\`${shown}\` exceeded ${timeoutMs} ms; the process tree was killed.`,
        });
      }
      if (status !== 0) {
        return settle({
          ok: false,
          code: "COMMAND_FAILED",
          command: shown,
          timedOut: false,
          message: `\`${shown}\` failed (exit ${status}).\n\n${failureExcerpt()}${captured}`,
        });
      }
      if (outOverflow) {
        return settle({
          ok: false,
          code: "STDOUT_TOO_LARGE",
          command: shown,
          timedOut: false,
          // Exit 0 is stated: for a mutating command the remote change may
          // have happened even though its output cannot be returned.
          message: `\`${shown}\` exited 0 but wrote more than ${maxStdoutBytes} bytes to stdout; ` +
            `its output is not returned rather than returned truncated.\n\n${captured}`,
        });
      }
      const out = Buffer.concat(outChunks).toString("utf8");
      settle({ ok: true, stdout: redact(out).trim(), captured });
    });
  });
}

/** Runs an npm script through npm's own JavaScript, never through a shim. */
export function runNpm(npmCli, args, opts = {}) {
  return runCommand(process.execPath, [npmCli, ...args], opts);
}

/** Runs the repository-local Firebase CLI through Node. */
export function runFirebase(firebaseCli, args, opts = {}) {
  return runCommand(process.execPath, [firebaseCli, ...args], opts);
}

/**
 * REQ-B-EXEC-03 — probes a tool's version, reading stdout AND stderr.
 *
 * `java -version` prints to stderr; a probe reading only stdout reports Java
 * as missing on a machine where the Rules emulator runs fine.
 */
export function probeTool(cmd, args, { redact = (x) => x, cwd } = {}) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    timeout: 15_000,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (r.error) return null; // binary genuinely not runnable
  const said = redact(`${r.stdout ?? ""}\n${r.stderr ?? ""}`).trim();
  return said.length > 0 ? said : null;
}

/**
 * Runs an ordered pipeline, stopping at the first failure.
 *
 * Returns the named result of every gate that ran, so the manifest records
 * what was actually proven rather than a single boolean.
 */
export async function runPipeline(steps, { onStep = () => {} } = {}) {
  const results = [];
  for (const step of steps) {
    onStep(step.label, "start");
    const r = await step.run();
    results.push({ label: step.label, ok: r.ok, code: r.code ?? null });
    onStep(step.label, r.ok ? "pass" : "fail");
    if (!r.ok) return { ok: false, results, failure: { label: step.label, ...r } };
  }
  return { ok: true, results };
}

/**
 * REQ-3-GHA-04 — environment handed to the Firebase CLI in remote phases.
 *
 * An ALLOWLIST, never `{ ...process.env }`: the GitHub OIDC request
 * variables (ACTIONS_ID_TOKEN_REQUEST_TOKEN / _URL) and GITHUB_TOKEN are
 * never passed, whatever else the job carries. HOME, USERPROFILE and
 * XDG_CONFIG_HOME point at an empty directory owned by this run, so no Firebase
 * user login stored on the machine can take precedence over the WIF
 * credentials named by GOOGLE_APPLICATION_CREDENTIALS.
 */
export const FIREBASE_CHILD_ENV_ALLOWLIST = Object.freeze([
  "PATH", "Path", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "PATHEXT",
  "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL",
  "GOOGLE_APPLICATION_CREDENTIALS",
]);

export function firebaseChildEnv(parentEnv, configHome) {
  if (typeof configHome !== "string" || configHome.length === 0) {
    throw new TypeError("firebaseChildEnv: an isolated configHome is required");
  }
  const env = {};
  for (const key of FIREBASE_CHILD_ENV_ALLOWLIST) {
    if (typeof parentEnv?.[key] === "string") env[key] = parentEnv[key];
  }
  env.HOME = configHome;
  env.USERPROFILE = configHome;
  env.XDG_CONFIG_HOME = configHome;
  env.CI = "true";
  return env;
}
