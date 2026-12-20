/**
 * Proof P1 (step-3 contract) — `runDeploy` driven through injected
 * dependencies. Every refusal is checked for:
 *   1. its code;
 *   2. the sequence of calls that PRECEDED it (proof that earlier gates were
 *      actually crossed, not that the run died at the first line);
 *   3. the ABSENCE of any mutating call: `deploy` / `functions:delete` on the
 *      Firebase CLI, `setProof` / `updateProof` on Firestore.
 *
 * The GitHub-API promotion cases (PROMO-02/04/06/07) are out of this lot: they
 * need fixtures captured on real runs (P2), and prod remote phases are closed
 * in step 3 (D5, `remotePhasesEnabled: false`).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import os from "node:os";
import { runDeploy, DeployRefusal, MUTATING_FIREBASE_COMMANDS, flutterRuntime, flutterToolArgs, realDeps } from "./deploy.mjs";
import { DEPLOY_WORKFLOW_REF, PROFILES } from "./deployProfiles.mjs";
import { world as recetteWorld, io as recetteIo } from "./deployRecette.sim.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const ROOT = path.join(path.sep, "virtual", "repo");
const STATE = path.join(ROOT, ".deploy");
const SHA = "a".repeat(40);
const HASH = "sha256:" + "f".repeat(64);
// sha256 of the empty body the fake fetch serves for index.html.
const INDEX_HEX = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const realText = (rel) => fs.readFileSync(path.join(REPO, rel), "utf8");
const FIREBASE_VERSION = JSON.parse(realText("tools/deploy/package-lock.json"))
  .packages["node_modules/firebase-tools"].version;

const STAGING_ENV_FILE = "SANDBOX_ENABLED=true\n";

// What deploy.yml hands each job. The build job has no id-token permission;
// the deploy job strips the OIDC request variables with `env -u` and gets
// GOOGLE_APPLICATION_CREDENTIALS from google-github-actions/auth.
const CI_STAGING = {
  GITHUB_ACTIONS: "true",
  GITHUB_WORKFLOW_REF: DEPLOY_WORKFLOW_REF,
  PHARMAPP_DEPLOY_ENVIRONMENT: "staging",
  PHARMAPP_DEPLOY_SHA: SHA,
};
const CREDS = { GOOGLE_APPLICATION_CREDENTIALS: "/ws/gha-creds-test.json" };
const ISOLATED_ENV = Object.freeze({ PATH: "/bin", HOME: "/isolated" });
const WEB_VARS = {
  PHARMAPP_STAGING_APP_API_KEY: "AIzaAppKeyForTestsOnly000000000000",
  PHARMAPP_STAGING_APP_APP_ID: "1:123456:web:abc123",
  PHARMAPP_STAGING_APP_SENDER_ID: "123456",
  PHARMAPP_STAGING_ADMIN_API_KEY: "AIzaAdminKeyForTestsOnly00000000000",
  PHARMAPP_STAGING_ADMIN_APP_ID: "1:123456:web:def456",
  PHARMAPP_STAGING_ADMIN_SENDER_ID: "123456",
};

const EXPECTED = ["alpha", "beta"];

function row(name, overrides = {}) {
  return {
    id: name, region: "europe-west1", runtime: "nodejs22", platform: "gcfv2", state: "ACTIVE",
    callableTrigger: {}, ...overrides,
  };
}

function sdkConfig(appId, apiKey) {
  return JSON.stringify({ result: { fileContents: `firebase.initializeApp(${JSON.stringify({
    projectId: "mediexchange-staging", apiKey, appId, messagingSenderId: "123456" })});` } });
}

/**
 * Builds a fake dependency set. `calls` is the ordered log the assertions
 * read; `mutations` collects every call that would change a remote project.
 */
function harness({
  env = {},
  files = {},
  inventory = [row("alpha"), row("beta")],
  endpoints = { alpha: { platform: "gcfv2", region: "europe-west1", kind: "callableTrigger" },
    beta: { platform: "gcfv2", region: "europe-west1", kind: "callableTrigger" } },
  branch = "main",
  headSha = SHA,
  // Per-stage overrides of the payload hashes: { build: {...}, deploy: {...} }.
  hashes = {},
  // What `functions:delete <name>` does to the fake remote: "remove" (the
  // name leaves the inventory), "keep" (the CLI reports success but the name
  // stays listed) or "fail" (the CLI reports a failure).
  deleteEffect = "remove",
} = {}) {
  const calls = [];
  const mutations = [];
  const npmEnvs = [];
  let stageTag = "build";
  const written = new Map();
  let proof = null;
  let lockHeld = null;

  const fileMap = new Map(Object.entries({
    "firebase.json": realText("firebase.json"),
    ".firebaserc": realText(".firebaserc"),
    "functions/package.json": realText("functions/package.json"),
    "tools/deploy/package.json": realText("tools/deploy/package.json"),
    "tools/deploy/package-lock.json": realText("tools/deploy/package-lock.json"),
    "functions/.env.mediexchange-staging": STAGING_ENV_FILE,
    "firestore.rules": "rules_version = '2';\n",
    ...files,
  }).map(([rel, text]) => [path.join(ROOT, rel), text]));

  const firebaseInventory = () => JSON.stringify({ result: inventory });

  const deps = {
    root: ROOT,
    stateDir: STATE,
    env,
    pid: 4242,
    hostname: "test-host",
    now: () => 1_700_000_000_000,
    say: () => {},
    fs: {
      readText: (file) => (written.has(file) ? written.get(file) : fileMap.get(file) ?? null),
      writeText: (file, text) => { calls.push(`fs.write ${path.relative(ROOT, file).split(path.sep).join("/")}`); written.set(file, text); },
      mkdirp: () => {},
      exists: () => true,
    },
    git: async (args) => {
      calls.push(`git ${args.join(" ")}`);
      const key = args.join(" ");
      if (key.startsWith("status")) return { ok: true, stdout: "" };
      if (key === "rev-parse HEAD") return { ok: true, stdout: headSha };
      if (key === "rev-parse --abbrev-ref HEAD") return { ok: true, stdout: branch };
      if (key === "remote") return { ok: true, stdout: "origin" };
      if (key.startsWith("ls-remote")) return { ok: true, stdout: `${headSha}\trefs/heads/${branch}` };
      return { ok: false, message: `unexpected git ${key}` };
    },
    lock: {
      read: () => { calls.push("lock.read"); return lockHeld; },
      acquire: (meta) => { calls.push("lock.acquire"); lockHeld = { ...meta, uuid: "u-1", startedAtMs: meta.nowMs }; return { ok: true, uuid: "u-1" }; },
      release: (uuid) => { calls.push("lock.release"); assert.equal(uuid, "u-1"); lockHeld = null; return { ok: true, released: true }; },
    },
    npmRuntime: () => ({ ok: true, npmCli: "/npm-cli.js" }),
    bootstrapTools: () => ({ node: "v22.0.0", npm: "10.0.0", java: "21", flutter: "/flutter" }),
    runNpm: async (_cli, args, opts) => {
      calls.push(`npm ${args.join(" ")}`);
      npmEnvs.push({ stage: stageTag, args: args.join(" "), env: opts?.env ?? null });
      return { ok: true, stdout: "" };
    },
    resolveFirebaseCli: () => ({ ok: true, version: FIREBASE_VERSION, firebaseCli: "/firebase.js" }),
    runFirebase: async (_cli, args, opts) => {
      calls.push(`firebase ${args.join(" ")}`);
      // REQ-3-GHA-04: the CLI (and the hooks it runs) gets the isolated
      // environment, by identity: not the job environment, not a copy of it.
      assert.equal(opts?.env, ISOLATED_ENV, "the Firebase CLI did not get the isolated environment");
      if (MUTATING_FIREBASE_COMMANDS.includes(args[0])) mutations.push(`firebase ${args.join(" ")}`);
      if (args[0] === "functions:delete") {
        // COMMAND_FAILED: the code the real runner emits (deployRunner.mjs).
        if (deleteEffect === "fail") return { ok: false, code: "COMMAND_FAILED", message: "simulated failure" };
        const i = inventory.findIndex((r) => r.id === args[1]);
        if (deleteEffect === "remove" && i >= 0) inventory.splice(i, 1);
        return { ok: true, stdout: "" };
      }
      if (args[0] === "functions:list") return { ok: true, stdout: firebaseInventory() };
      if (args[0] === "apps:sdkconfig") {
        const appId = args[2];
        const key = appId === WEB_VARS.PHARMAPP_STAGING_APP_APP_ID ? WEB_VARS.PHARMAPP_STAGING_APP_API_KEY : WEB_VARS.PHARMAPP_STAGING_ADMIN_API_KEY;
        return { ok: true, stdout: sdkConfig(appId, key) };
      }
      return { ok: true, stdout: "" };
    },
    isolatedEnv: () => ISOLATED_ENV,
    flutter: {
      runtime: () => ({ root: "/flutter" }),
      run: async (_rt, args, { cwd }) => { calls.push(`flutter ${path.basename(cwd)} ${args.join(" ")}`); return { ok: true }; },
    },
    hash: {
      functions: () => { calls.push("hash.functions"); return { hash: hashes[stageTag]?.functions ?? HASH, fileCount: 10 }; },
      directory: () => hashes[stageTag]?.directory ?? HASH,
      file: () => INDEX_HEX,
      text: (t) => createHash("sha256").update(t, "utf8").digest("hex"),
    },
    exportedNames: () => { calls.push("exportedNames"); return EXPECTED; },
    localEndpoints: async () => { calls.push("localEndpoints"); return endpoints; },
    fetch: async (url) => {
      calls.push(`fetch ${url}`);
      return {
        ok: true, status: 200,
        text: async () => "ok",
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    },
    // Faithful to realDeps: opening the store is recorded, and refused for a
    // profile without a proof document (prod, contract §6.4).
    firestore: (profile) => {
      calls.push("firestore.open");
      if (!profile.proofDocId) {
        throw new DeployRefusal({ code: "PROOF_LOCATION_UNDECIDED", message: `No proof document for profile '${profile.name}'.` });
      }
      return {
      getProof: async () => { calls.push("firestore.getProof"); return proof; },
      setProof: async (data) => { calls.push("firestore.setProof"); mutations.push("firestore.setProof"); proof = data; },
      updateProof: async (data) => { calls.push("firestore.updateProof"); mutations.push("firestore.updateProof"); proof = { ...proof, ...data }; },
      serverTimestamp: () => ({ toMillis: () => 1 }),
      proposalWithDelivery: async () => ({ proposal: null, delivery: null, ledger: [] }),
      };
    },
    // L5: the recette io. Its own behaviour is tested in deployRecette.test.mjs;
    // here a sign-in that fails proves the wiring and the ordering. As in
    // realDeps, the receipt doors write through the proof store.
    recette: (profile, store) => {
      calls.push(`recette.open ${profile.name}`);
      assert.equal(typeof store?.updateProof, "function", "the recette did not get the proof store");
      return {
        now: () => 1_700_000_000_000,
        clearReceipt: async () => { calls.push("recette.clearReceipt"); await store.updateProof({ recette: null }); },
        signIn: async (role) => { calls.push(`recette.signIn ${role}`); throw new Error("no credentials in tests"); },
      };
    },
    remoteClient: () => ({ bucketVersioning: async () => true }),
    inspect: {
      functionSet: async (_c, names) => { calls.push(`inspect.functions ${names.join(",")}`); return names.map((name) => ({ name, revision: "r", uri: "https://x", source: { bucket: "b" }, artifactHash: HASH })); },
      compareRevisions: () => true,
      hosting: async (_c, site) => { calls.push(`inspect.hosting ${site}`); return { site, version: "v", artifactHash: HASH }; },
      rules: async () => { calls.push("inspect.rules"); return { ruleset: "projects/mediexchange-staging/rulesets/1" }; },
    },
  };
  return {
    deps, calls, mutations, written, npmEnvs,
    isLocked: () => lockHeld !== null,
    /** Marks the start of the next stage; later assertions read only its calls. */
    enterStage: (tag) => { stageTag = tag; calls.push(`=== ${tag}`); },
    /** Calls made since the last stage marker. */
    stageCalls: () => calls.slice(calls.lastIndexOf(`=== ${stageTag}`) + 1),
  };
}

async function refusal(argv, h) {
  try {
    await runDeploy({ argv, deps: h.deps });
  } catch (e) {
    if (e instanceof DeployRefusal) return e;
    throw e;
  }
  assert.fail("expected a refusal");
}

function assertNoMutation(h) {
  assert.deepEqual(h.mutations, [], "a refusal was preceded by a mutating call");
}

/** `expected` must appear in `calls`, in this order (not necessarily adjacent). */
function assertSequence(calls, expected) {
  let i = 0;
  for (const c of calls) if (i < expected.length && c.startsWith(expected[i])) i += 1;
  assert.equal(i, expected.length, `call sequence missing '${expected[i]}' in:\n${calls.join("\n")}`);
}

const LOCAL_GATES = [
  "git status", "git rev-parse HEAD", "git rev-parse --abbrev-ref HEAD", "git remote", "git ls-remote",
];
const CI_GATES = ["git status", "git rev-parse HEAD"];
const AFTER_LOCK = [
  "lock.acquire", "npm ci --prefix functions", "npm ci --prefix tools/deploy",
  "npm --prefix functions run build", "npm --prefix functions run verify:exports", "npm --prefix functions test",
  "npm --prefix functions run test:barrier", "npm run test:deploy", "npm --prefix functions run test:rules",
];
const DEPLOY_INSTALL = [
  "lock.acquire", "npm ci --ignore-scripts --prefix functions", "npm ci --ignore-scripts --prefix tools/deploy",
];

const STAGING = "--project=mediexchange-staging";

/** Runs the build job of `phase` on `h`; it must pass. */
async function buildJob(h, phase = "expand", extraEnv = {}) {
  h.enterStage("build");
  h.deps.env = { ...CI_STAGING, ...WEB_VARS, ...extraEnv };
  const r = await runDeploy({ argv: [phase, STAGING, "--stage=build"], deps: h.deps });
  assert.equal(r.stage, "build");
  return r;
}

/** Runs the deploy job on the SAME fake file system the build job wrote. */
function deployJob(h, phase = "expand", extraEnv = {}) {
  h.enterStage("deploy");
  h.deps.env = { ...CI_STAGING, ...WEB_VARS, ...CREDS, ...extraEnv };
  return runDeploy({ argv: [phase, STAGING, "--stage=deploy"], deps: h.deps });
}

async function deployRefusal(h, phase = "expand", extraEnv = {}) {
  try {
    await deployJob(h, phase, extraEnv);
  } catch (e) {
    if (e instanceof DeployRefusal) return e;
    throw e;
  }
  assert.fail("expected the deploy stage to refuse");
}

describe("P1 — profile and run-context refusals happen before anything runs", () => {
  test("unknown project → PROFILE_UNKNOWN, nothing called", async () => {
    const h = harness();
    const e = await refusal(["preflight", "--project=some-other-project"], h);
    assert.equal(e.code, "PROFILE_UNKNOWN");
    assert.deepEqual(h.calls, []);
    assertNoMutation(h);
  });

  test("missing project → PROJECT_MISSING", async () => {
    const h = harness();
    assert.equal((await refusal(["preflight"], h)).code, "PROJECT_MISSING");
    assert.deepEqual(h.calls, []);
  });

  test("--project=<id>=x is read whole (unknown), never truncated to <id>", async () => {
    const h = harness();
    assert.equal((await refusal(["preflight", "--project=mediexchange-staging=x"], h)).code, "PROFILE_UNKNOWN");
    assert.deepEqual(h.calls, []);
  });

  test("two projects, two phases or two stages → ARGS_AMBIGUOUS, nothing called", async () => {
    for (const argv of [
      ["preflight", STAGING, "--project=mediexchange"],
      ["preflight", "expand", STAGING],
      ["expand", STAGING, "--stage=build", "--stage=deploy"],
    ]) {
      const h = harness({ env: CI_STAGING });
      assert.equal((await refusal(argv, h)).code, "ARGS_AMBIGUOUS", argv.join(" "));
      assert.deepEqual(h.calls, []);
    }
  });

  test("recette is a staging-only phase: prod → PHASE_UNKNOWN before anything runs (L5)", async () => {
    const h = harness({ env: { ...CI_STAGING, PHARMAPP_DEPLOY_ENVIRONMENT: "production" } });
    assert.equal((await refusal(["recette", "--project=mediexchange", "--stage=build"], h)).code, "PHASE_UNKNOWN");
    assert.deepEqual(h.calls, []);
  });

  test("expand outside CI → NOT_IN_CI", async () => {
    const h = harness({ env: { ...WEB_VARS } });
    assert.equal((await refusal(["expand", STAGING], h)).code, "NOT_IN_CI");
    assert.deepEqual(h.calls, []);
  });

  // The deploy stage keeps all three RUN-01 conditions; the build stage is
  // exempt from the last two since v3.3 (tests in the REQ-3-CI-01 block).
  test("deploy stage from another workflow → WRONG_WORKFLOW", async () => {
    const h = harness({ env: { ...CI_STAGING, ...CREDS, GITHUB_WORKFLOW_REF: "crepmaster/pharmapp/.github/workflows/ci.yml@refs/heads/main" } });
    assert.equal((await refusal(["expand", STAGING, "--stage=deploy"], h)).code, "WRONG_WORKFLOW");
    assert.deepEqual(h.calls, []);
  });

  test("deploy stage in the environment of another profile → WRONG_ENVIRONMENT", async () => {
    const h = harness({ env: { ...CI_STAGING, ...CREDS, PHARMAPP_DEPLOY_ENVIRONMENT: "production" } });
    assert.equal((await refusal(["expand", STAGING, "--stage=deploy"], h)).code, "WRONG_ENVIRONMENT");
    assert.deepEqual(h.calls, []);
  });

  test("deploy stage with no environment declared → WRONG_ENVIRONMENT", async () => {
    const { PHARMAPP_DEPLOY_ENVIRONMENT: _omitted, ...noEnvironment } = CI_STAGING;
    const h = harness({ env: { ...noEnvironment, ...CREDS } });
    assert.equal((await refusal(["expand", STAGING, "--stage=deploy"], h)).code, "WRONG_ENVIRONMENT");
    assert.deepEqual(h.calls, []);
  });

  test("build stage outside GitHub Actions → NOT_IN_CI (locally, only preflight)", async () => {
    for (const GITHUB_ACTIONS of [undefined, "1", "TRUE"]) {
      const h = harness({ env: { ...WEB_VARS, PHARMAPP_DEPLOY_SHA: SHA, ...(GITHUB_ACTIONS ? { GITHUB_ACTIONS } : {}) } });
      assert.equal((await refusal(["expand", STAGING, "--stage=build"], h)).code, "NOT_IN_CI", String(GITHUB_ACTIONS));
      assert.deepEqual(h.calls, []);
    }
  });

  test("prod expand from the right workflow and environment → PHASE_NOT_ENABLED_FOR_PROFILE (D5)", async () => {
    const h = harness({ env: { ...CI_STAGING, PHARMAPP_DEPLOY_ENVIRONMENT: "production" } });
    assert.equal((await refusal(["expand", "--project=mediexchange", "--stage=build"], h)).code, "PHASE_NOT_ENABLED_FOR_PROFILE");
    assert.deepEqual(h.calls, []);
  });

  for (const phase of ["contract", "verify"]) {
    test(`prod ${phase} → PHASE_NOT_ENABLED_FOR_PROFILE`, async () => {
      const h = harness({ env: { ...CI_STAGING, ...CREDS, PHARMAPP_DEPLOY_ENVIRONMENT: "production" } });
      assert.equal((await refusal([phase, "--project=mediexchange", "--stage=deploy"], h)).code, "PHASE_NOT_ENABLED_FOR_PROFILE");
      assertNoMutation(h);
    });
  }
});

describe("P1 — stages (REQ-3-GHA-03/04): build without identity, deploy scrubbed", () => {
  test("CI without --stage → STAGE_REQUIRED, nothing called", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS } });
    assert.equal((await refusal(["expand", STAGING], h)).code, "STAGE_REQUIRED");
    assert.deepEqual(h.calls, []);
  });

  test("unknown stage → STAGE_UNKNOWN", async () => {
    const h = harness({ env: CI_STAGING });
    assert.equal((await refusal(["expand", STAGING, "--stage=all"], h)).code, "STAGE_UNKNOWN");
    assert.deepEqual(h.calls, []);
  });

  test("local preflight --stage=deploy → NOT_IN_CI (an identity-bearing preflight is CI-only)", async () => {
    const h = harness();
    assert.equal((await refusal(["preflight", STAGING, "--stage=deploy"], h)).code, "NOT_IN_CI");
    assert.deepEqual(h.calls, []);
  });

  test("preflight deploy stage from another workflow → WRONG_WORKFLOW (RUN-01 applies)", async () => {
    const h = harness({ env: { ...CI_STAGING, ...CREDS, GITHUB_WORKFLOW_REF: "x/y/.github/workflows/ci.yml@refs/heads/main" } });
    assert.equal((await refusal(["preflight", STAGING, "--stage=deploy"], h)).code, "WRONG_WORKFLOW");
  });

  for (const key of ["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL", "GOOGLE_APPLICATION_CREDENTIALS"]) {
    test(`build stage holding ${key} → BUILD_HAS_IDENTITY, nothing called`, async () => {
      const h = harness({ env: { ...CI_STAGING, ...WEB_VARS, [key]: "x" } });
      assert.equal((await refusal(["expand", STAGING, "--stage=build"], h)).code, "BUILD_HAS_IDENTITY");
      assert.deepEqual(h.calls, []);
    });
  }

  for (const key of ["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL", "GITHUB_TOKEN"]) {
    test(`deploy stage still holding ${key} → DEPLOY_ENV_NOT_SCRUBBED, nothing called`, async () => {
      const h = harness({ env: { ...CI_STAGING, ...WEB_VARS, ...CREDS, [key]: "x" } });
      assert.equal((await refusal(["expand", STAGING, "--stage=deploy"], h)).code, "DEPLOY_ENV_NOT_SCRUBBED");
      assert.deepEqual(h.calls, []);
    });
  }

  test("build stage: installs with scripts, tests, builds, writes the manifest — and calls nothing remote", async () => {
    const h = harness();
    await buildJob(h);
    const calls = h.stageCalls();
    assertSequence(calls, ["lock.read", ...CI_GATES, ...AFTER_LOCK, "flutter admin_panel pub get",
      "flutter admin_panel build web", "flutter pharmapp_unified build web", "git status", "fs.write .deploy/build/manifest.json", "lock.release"]);
    for (const prefix of ["firebase ", "firestore.", "fetch ", "inspect.", "localEndpoints"]) {
      assert.equal(calls.some((c) => c.startsWith(prefix)), false, `build stage made a '${prefix}' call`);
    }
    assert.equal(calls.some((c) => c.includes("--ignore-scripts")), false);
    const manifest = JSON.parse(h.written.get(path.join(STATE, "build", "manifest.json")));
    assert.equal(manifest.sha, SHA);
    assert.equal(manifest.phase, "expand");
    assert.equal(manifest.functions.hash, HASH);
    assert.match(manifest.hosting.app.definesFingerprint, /^sha256:[0-9a-f]{64}$/);
    // No web config value travels in the artefact, only its fingerprint.
    assert.equal(JSON.stringify(manifest).includes(WEB_VARS.PHARMAPP_STAGING_APP_API_KEY), false);
    assertNoMutation(h);
  });

  test("deploy stage: --ignore-scripts, every npm child isolated, no test, no web build", async () => {
    const h = harness();
    await buildJob(h);
    const r = await deployJob(h);
    assert.equal(r.ok, true);
    const calls = h.stageCalls();
    assertSequence(calls, ["lock.read", ...CI_GATES, ...DEPLOY_INSTALL, "npm --prefix functions run build"]);
    for (const forbidden of ["flutter", "npm --prefix functions test", "npm --prefix functions run test:", "npm run test:deploy", "npm ci --prefix"]) {
      assert.equal(calls.some((c) => c.startsWith(forbidden)), false, `deploy stage ran '${forbidden}'`);
    }
    const deployNpm = h.npmEnvs.filter((n) => n.stage === "deploy");
    assert.deepEqual(deployNpm.map((n) => n.args), [
      "ci --ignore-scripts --prefix functions", "ci --ignore-scripts --prefix tools/deploy", "--prefix functions run build",
    ]);
    for (const n of deployNpm) assert.equal(n.env, ISOLATED_ENV, `npm ${n.args} did not get the isolated env`);
  });

  test("deploy stage: functions/lib is recompiled HERE before any of it is loaded (review L3, MAJEUR A)", async () => {
    // localEndpoints and exportedNames load or read functions/lib; the Firebase
    // CLI's discovery loads it too. All of that must follow the local build.
    const h = harness();
    await buildJob(h);
    await deployJob(h);
    const calls = h.stageCalls();
    const build = calls.indexOf("npm --prefix functions run build");
    assert.ok(build >= 0, "the deploy stage did not recompile functions/lib");
    for (const [i, c] of calls.entries()) {
      // hash.functions too: the compared hash must be the lib compiled HERE
      // (architect review L3 round 2, MINEUR 1).
      if (["localEndpoints", "exportedNames", "hash.functions"].includes(c) || c.startsWith("firebase ")) {
        assert.ok(i > build, `'${c}' ran before the local build`);
      }
    }
  });
});

// What ci.yml's deploy-build job hands the build stage (REQ-3-CI-01): another
// workflow ref, NO declared environment, the tested commit as the SHA.
const CI_YML = {
  GITHUB_ACTIONS: "true",
  GITHUB_WORKFLOW_REF: "crepmaster/pharmapp/.github/workflows/ci.yml@refs/pull/17/merge",
  PHARMAPP_DEPLOY_SHA: SHA,
};

async function ciYmlBuild(h, env, phase = "expand") {
  h.enterStage("build");
  h.deps.env = env;
  return runDeploy({ argv: [phase, STAGING, "--stage=build"], deps: h.deps });
}

async function ciYmlRefusal(h, env, phase = "expand") {
  try {
    await ciYmlBuild(h, env, phase);
  } catch (e) {
    if (e instanceof DeployRefusal) return e;
    throw e;
  }
  assert.fail("expected the ci.yml build stage to refuse");
}

describe("REQ-3-CI-01 / RUN-01 exception (v3.3) — the build stage runs from ci.yml", () => {
  // Since v3.3 deploy.yml's build ALSO passes RUN-01 through the exception, so
  // the comparison below proves that nothing downstream reads the workflow ref
  // or the declared environment; it does not compare with the pre-v3.3 path.
  // The CI-mode assertions prove the run is treated as CI (CI gates, no local
  // gates; the checkout check itself is proven by the DEPLOY_SHA_* tests): an
  // exception returning `ci: false` would take the local path
  // on both sides and keep the two call lists equal (architect review CI-01).
  test("from ci.yml (pull request, branch push, fork), no environment: CI mode, the SAME calls and manifest as deploy.yml's build", async () => {
    const reference = harness();
    await buildJob(reference);
    const referenceManifest = reference.written.get(path.join(STATE, "build", "manifest.json"));
    for (const ref of [
      CI_YML.GITHUB_WORKFLOW_REF,
      "crepmaster/pharmapp/.github/workflows/ci.yml@refs/heads/chore/ci-deploy-build",
      "someone/pharmapp/.github/workflows/ci.yml@refs/heads/main",
    ]) {
      const h = harness();
      const r = await ciYmlBuild(h, { ...CI_YML, GITHUB_WORKFLOW_REF: ref, ...WEB_VARS });
      assert.equal(r.stage, "build", ref);
      assertSequence(h.stageCalls(), ["lock.read", ...CI_GATES, ...AFTER_LOCK, "flutter pharmapp_unified build web", "fs.write .deploy/build/manifest.json"]);
      for (const local of ["git rev-parse --abbrev-ref HEAD", "git remote", "git ls-remote"]) {
        assert.equal(h.calls.some((c) => c.startsWith(local)), false, `ci.yml build ran the local gate '${local}' (${ref})`);
      }
      assert.deepEqual(h.calls, reference.calls, `ci.yml build diverged from deploy.yml build (${ref})`);
      assert.equal(h.written.get(path.join(STATE, "build", "manifest.json")), referenceManifest, ref);
      for (const prefix of ["firebase ", "firestore.", "fetch ", "inspect.", "localEndpoints"]) {
        assert.equal(h.calls.some((c) => c.startsWith(prefix)), false, `ci.yml build made a '${prefix}' call`);
      }
      assertNoMutation(h);
    }
  });

  for (const key of ["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL", "GOOGLE_APPLICATION_CREDENTIALS"]) {
    test(`from ci.yml, holding ${key} → BUILD_HAS_IDENTITY, nothing called`, async () => {
      const h = harness();
      assert.equal((await ciYmlRefusal(h, { ...CI_YML, ...WEB_VARS, [key]: "x" })).code, "BUILD_HAS_IDENTITY");
      assert.deepEqual(h.stageCalls(), []);
    });
  }

  test("from ci.yml without PHARMAPP_DEPLOY_SHA → DEPLOY_SHA_INVALID, before the lock", async () => {
    const { PHARMAPP_DEPLOY_SHA: _omitted, ...noSha } = CI_YML;
    const h = harness();
    assert.equal((await ciYmlRefusal(h, { ...noSha, ...WEB_VARS })).code, "DEPLOY_SHA_INVALID");
    assert.equal(h.calls.includes("lock.acquire"), false);
    assertNoMutation(h);
  });

  test("from ci.yml with a SHA that is not the checkout → DEPLOY_SHA_MISMATCH", async () => {
    const h = harness({ headSha: "b".repeat(40) });
    assert.equal((await ciYmlRefusal(h, { ...CI_YML, ...WEB_VARS })).code, "DEPLOY_SHA_MISMATCH");
    assertNoMutation(h);
  });

  test("from ci.yml without the repository variables (fork PR, residual 1) → WEB_CONFIG_MISSING, fail-closed", async () => {
    const h = harness();
    assert.equal((await ciYmlRefusal(h, { ...CI_YML })).code, "WEB_CONFIG_MISSING");
    assert.equal(h.calls.includes("lock.acquire"), false);
    assertNoMutation(h);
  });

  test("from ci.yml, the deploy stage stays refused → WRONG_WORKFLOW, nothing called", async () => {
    const h = harness({ env: { ...CI_YML, ...WEB_VARS, ...CREDS, PHARMAPP_DEPLOY_ENVIRONMENT: "staging" } });
    assert.equal((await refusal(["expand", STAGING, "--stage=deploy"], h)).code, "WRONG_WORKFLOW");
    assert.deepEqual(h.calls, []);
  });

  test("from ci.yml, a build with no --stage → WRONG_WORKFLOW (the exception is the build stage only)", async () => {
    const h = harness({ env: { ...CI_YML, ...WEB_VARS } });
    assert.equal((await refusal(["expand", STAGING], h)).code, "WRONG_WORKFLOW");
    assert.deepEqual(h.calls, []);
  });

  test("from ci.yml, prod expand build → PHASE_NOT_ENABLED_FOR_PROFILE (D5 still holds)", async () => {
    const h = harness({ files: { "functions/.env.mediexchange": "# none\n" } });
    h.enterStage("build");
    h.deps.env = { ...CI_YML, ...WEB_VARS };
    try {
      await runDeploy({ argv: ["expand", "--project=mediexchange", "--stage=build"], deps: h.deps });
      assert.fail("expected a refusal");
    } catch (e) {
      if (!(e instanceof DeployRefusal)) throw e;
      assert.equal(e.code, "PHASE_NOT_ENABLED_FOR_PROFILE");
    }
    assert.deepEqual(h.stageCalls(), []);
  });
});

describe("P1 — the deploy stage holds the artefact to the build manifest", () => {
  test("no build manifest → BUILD_MANIFEST_MISSING before the lock and any install", async () => {
    const h = harness();
    const e = await deployRefusal(h);
    assert.equal(e.code, "BUILD_MANIFEST_MISSING");
    assert.equal(h.stageCalls().some((c) => c === "lock.acquire" || c.startsWith("npm ")), false);
    assertNoMutation(h);
  });

  test("manifest of another phase → BUILD_MANIFEST_MISMATCH", async () => {
    const h = harness();
    await buildJob(h, "verify");
    assert.equal((await deployRefusal(h, "expand")).code, "BUILD_MANIFEST_MISMATCH");
    assertNoMutation(h);
  });

  test("manifest of another SHA → BUILD_MANIFEST_MISMATCH", async () => {
    const h = harness();
    await buildJob(h);
    const file = path.join(STATE, "build", "manifest.json");
    h.written.set(file, h.written.get(file).replace(SHA, "c".repeat(40)));
    assert.equal((await deployRefusal(h)).code, "BUILD_MANIFEST_MISMATCH");
    assertNoMutation(h);
  });

  test("web config changed between the two jobs → BUILD_MANIFEST_MISMATCH", async () => {
    const h = harness();
    await buildJob(h);
    const e = await deployRefusal(h, "expand", { PHARMAPP_STAGING_APP_API_KEY: "AIzaAnotherKeyForTestsOnly0000000000" });
    assert.equal(e.code, "BUILD_MANIFEST_MISMATCH");
    assert.match(e.message, /hosting app defines/);
    assertNoMutation(h);
  });

  test("functions/lib compiled in the deploy stage differs from the tested one → ARTIFACT_MISMATCH, no Firebase call", async () => {
    const h = harness({ hashes: { deploy: { functions: "sha256:" + "0".repeat(64) } } });
    await buildJob(h);
    assert.equal((await deployRefusal(h)).code, "ARTIFACT_MISMATCH");
    assert.equal(h.stageCalls().some((c) => c.startsWith("firebase ")), false);
    assertNoMutation(h);
    assert.equal(h.isLocked(), false);
  });

  test("a web build from the artefact differs → HOSTING_ARTIFACT_MISMATCH, no Firebase call", async () => {
    const h = harness({ hashes: { deploy: { directory: "sha256:" + "1".repeat(64) } } });
    await buildJob(h);
    assert.equal((await deployRefusal(h)).code, "HOSTING_ARTIFACT_MISMATCH");
    assert.equal(h.stageCalls().some((c) => c.startsWith("firebase ")), false);
    assertNoMutation(h);
  });
});

describe("P1 — CI checkout identity", () => {
  test("HEAD is not the dispatched SHA → DEPLOY_SHA_MISMATCH after the clean-tree gate", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS }, headSha: "b".repeat(40) });
    const e = await refusal(["expand", STAGING, "--stage=build"], h);
    assert.equal(e.code, "DEPLOY_SHA_MISMATCH");
    assertSequence(h.calls, ["lock.read", ...CI_GATES]);
    assertNoMutation(h);
  });

  test("dispatched SHA malformed → DEPLOY_SHA_INVALID", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS, PHARMAPP_DEPLOY_SHA: "main" } });
    assert.equal((await refusal(["expand", STAGING, "--stage=build"], h)).code, "DEPLOY_SHA_INVALID");
    assertNoMutation(h);
  });
});

describe("P1 — Functions env allowlist (L6, REQ-3-PROD-01)", () => {
  test("FUNCTIONS_EMULATOR in the staging env file → ENV_FORBIDDEN_KEY", async () => {
    const h = harness({ files: { "functions/.env.mediexchange-staging": "SANDBOX_ENABLED=true\nFUNCTIONS_EMULATOR=true\n" } });
    const e = await refusal(["preflight", STAGING], h);
    assert.equal(e.code, "ENV_FORBIDDEN_KEY");
    assertSequence(h.calls, ["lock.read", ...LOCAL_GATES]);
    assert.equal(h.calls.includes("lock.acquire"), false);
    assertNoMutation(h);
  });

  test("FUNCTIONS_EMULATOR in the generic .env (loaded for every project) → ENV_FORBIDDEN_KEY", async () => {
    const h = harness({ files: { "functions/.env": "FUNCTIONS_EMULATOR=true\n" } });
    assert.equal((await refusal(["preflight", STAGING], h)).code, "ENV_FORBIDDEN_KEY");
  });

  test("SANDBOX_ENABLED in a prod env file → ENV_KEY_NOT_ALLOWED", async () => {
    const h = harness({ files: { "functions/.env.mediexchange": "SANDBOX_ENABLED=true\n" } });
    const e = await refusal(["preflight", "--project=mediexchange"], h);
    assert.equal(e.code, "ENV_KEY_NOT_ALLOWED");
    assertSequence(h.calls, ["lock.read", ...LOCAL_GATES]);
    assertNoMutation(h);
  });

  test("SANDBOX_ENABLED via the .env.prod alias file → ENV_KEY_NOT_ALLOWED", async () => {
    const h = harness({ files: { "functions/.env.prod": "SANDBOX_ENABLED=true\n" } });
    assert.equal((await refusal(["preflight", "--project=mediexchange"], h)).code, "ENV_KEY_NOT_ALLOWED");
  });

  test("an unknown key in the staging file → ENV_KEY_NOT_ALLOWED", async () => {
    const h = harness({ files: { "functions/.env.mediexchange-staging": "SANDBOX_ENABLED=true\nPAYSTACK_SECRET=x\n" } });
    assert.equal((await refusal(["preflight", STAGING], h)).code, "ENV_KEY_NOT_ALLOWED");
  });

  test("staging without SANDBOX_ENABLED → ENV_REQUIRED_MISSING", async () => {
    const h = harness({ files: { "functions/.env.mediexchange-staging": null } });
    assert.equal((await refusal(["preflight", STAGING], h)).code, "ENV_REQUIRED_MISSING");
  });

  test("the deploy stage re-checks the env files of its own checkout", async () => {
    const h = harness();
    await buildJob(h);
    h.deps.fs.writeText(path.join(ROOT, "functions", ".env.mediexchange-staging"), "SANDBOX_ENABLED=true\nX=1\n");
    assert.equal((await deployRefusal(h)).code, "ENV_KEY_NOT_ALLOWED");
    assertNoMutation(h);
  });
});

describe("P1 — web configuration (D12, REQ-3-PROD-02)", () => {
  test("expand without the repository variables → WEB_CONFIG_MISSING before the lock", async () => {
    const h = harness({ env: { ...CI_STAGING } });
    const e = await refusal(["expand", STAGING, "--stage=build"], h);
    assert.equal(e.code, "WEB_CONFIG_MISSING");
    assertSequence(h.calls, ["lock.read", ...CI_GATES]);
    assert.equal(h.calls.includes("lock.acquire"), false);
    assertNoMutation(h);
  });

  test("app id and sender id disagree → WEB_CONFIG_INVALID", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS, PHARMAPP_STAGING_APP_SENDER_ID: "999" } });
    assert.equal((await refusal(["expand", STAGING, "--stage=build"], h)).code, "WEB_CONFIG_INVALID");
    assertNoMutation(h);
  });

  test("an API key not registered on the target project → WEB_SDK_CONFIG_MISMATCH in the deploy stage, before any mutation", async () => {
    // Architect review L8 D1: project id, defines and build-info would all say
    // the right project; only the key is foreign. The target project's
    // registered app config (apps:sdkconfig) is the authority. It needs an
    // identity, so it runs in the deploy stage; the build job (no identity)
    // has built with the foreign key, and nothing of it is deployed.
    const foreign = { PHARMAPP_STAGING_ADMIN_API_KEY: "AIzaForeignKeyForTestsOnly0000000000" };
    const h = harness();
    await buildJob(h, "expand", foreign);
    const e = await deployRefusal(h, "expand", foreign);
    assert.equal(e.code, "WEB_SDK_CONFIG_MISMATCH");
    assert.ok(h.stageCalls().some((c) => c.startsWith("firebase apps:sdkconfig")), "the registered config was not consulted");
    assert.equal(h.stageCalls().some((c) => c.startsWith("firebase functions:list")), false, "remote work began before the check");
    assertNoMutation(h);
  });
});

describe("P1 — remote inventory refusals (REQ-3-DEL-01/02) come before any mutation", () => {
  const BEFORE_MUTATION = ["lock.read", ...CI_GATES, ...DEPLOY_INSTALL, "git status", "firebase apps:sdkconfig",
    "firebase functions:list", "inspect.functions", "inspect.rules"];

  async function expandRefusal(opts) {
    const h = harness(opts);
    await buildJob(h);
    return { h, e: await deployRefusal(h) };
  }

  test("a remote Function absent from this commit and not allowlisted → UNEXPECTED_REMOTE_FUNCTION", async () => {
    const { h, e } = await expandRefusal({ inventory: [row("alpha"), row("beta"), row("legacyThing")] });
    assert.equal(e.code, "UNEXPECTED_REMOTE_FUNCTION");
    assert.match(e.message, /legacyThing/);
    assertSequence(h.stageCalls(), BEFORE_MUTATION);
    assertNoMutation(h);
    assert.equal(h.isLocked(), false, "the refusal must release the lock it owns");
  });

  test("an expected Function deployed on another platform → UNSAFE_MIGRATION_REQUIRED", async () => {
    const { h, e } = await expandRefusal({ inventory: [row("alpha", { platform: "gcfv1" }), row("beta")] });
    assert.equal(e.code, "UNSAFE_MIGRATION_REQUIRED");
    assertSequence(h.stageCalls(), [...BEFORE_MUTATION, "localEndpoints"]);
    assertNoMutation(h);
  });

  test("an expected Function with another trigger family → UNSAFE_MIGRATION_REQUIRED", async () => {
    const trig = row("beta");
    delete trig.callableTrigger;
    trig.httpsTrigger = {};
    const { h, e } = await expandRefusal({ inventory: [row("alpha"), trig] });
    assert.equal(e.code, "UNSAFE_MIGRATION_REQUIRED");
    assertNoMutation(h);
  });

  test("an expected Function in another region → UNSAFE_MIGRATION_REQUIRED", async () => {
    const { h, e } = await expandRefusal({ inventory: [row("alpha", { region: "us-central1" }), row("beta")] });
    assert.equal(e.code, "UNSAFE_MIGRATION_REQUIRED");
    assertNoMutation(h);
  });
});

describe("Lot H1 — the deletion loop of expand (REQ-3-DEL-01), staging allowedDeletions", () => {
  // The retired endpoint, as the remote inventory lists an HTTPS v2 Function.
  function retired() {
    const r = row("createAdminUser", { httpsTrigger: {} });
    delete r.callableTrigger;
    return r;
  }
  const DELETE = "firebase functions:delete createAdminUser --region europe-west1 --project mediexchange-staging --force";

  test("an allow-listed remote Function is deleted after the snapshot and before any deploy, then confirmed gone", async () => {
    const inventory = [row("alpha"), row("beta"), retired()];
    const h = harness({ inventory });
    await buildJob(h);
    const r = await deployJob(h);
    assert.equal(r.ok, true);
    assert.deepEqual(h.mutations, [
      DELETE,
      "firebase deploy --only firestore:indexes --project mediexchange-staging --non-interactive",
      "firebase deploy --only functions --project mediexchange-staging --non-interactive",
      "firebase deploy --only hosting:admin --project mediexchange-staging --non-interactive",
      "firebase deploy --only hosting:app --project mediexchange-staging --non-interactive",
      "firestore.setProof",
    ]);
    // The rollback snapshot covers the Function before it is deleted.
    assert.ok(h.stageCalls().some((c) => c.startsWith("inspect.functions") && c.includes("createAdminUser")),
      "the snapshot did not cover the Function about to be deleted");
    assertSequence(h.stageCalls(), ["firebase functions:list", "inspect.functions", "inspect.rules",
      "fs.write .deploy/rollback-before-", "localEndpoints", DELETE, "firebase functions:list",
      "firebase deploy --only firestore:indexes", "firebase deploy --only functions"]);
    assert.deepEqual(inventory.map((x) => x.id), ["alpha", "beta"]);
    assert.equal(h.isLocked(), false);
  });

  test("a deletion the CLI reports but the inventory still lists → FUNCTION_DELETE_UNCONFIRMED, nothing deployed", async () => {
    const h = harness({ inventory: [row("alpha"), row("beta"), retired()], deleteEffect: "keep" });
    await buildJob(h);
    const e = await deployRefusal(h);
    assert.equal(e.code, "FUNCTION_DELETE_UNCONFIRMED");
    assert.match(e.message, /createAdminUser/);
    assert.deepEqual(h.mutations, [DELETE]);
    assertSequence(h.stageCalls(), [DELETE, "firebase functions:list"]);
    assert.equal(h.isLocked(), false, "the refusal must release the lock it owns");
  });

  test("a deletion the CLI reports as failed → refused with its code, nothing deployed", async () => {
    const h = harness({ inventory: [row("alpha"), row("beta"), retired()], deleteEffect: "fail" });
    await buildJob(h);
    const e = await deployRefusal(h);
    assert.equal(e.code, "COMMAND_FAILED");
    assert.match(e.message, /delete createAdminUser/);
    assert.deepEqual(h.mutations, [DELETE]);
    assert.equal(h.isLocked(), false, "the refusal must release the lock it owns");
  });

  test("one allow-listed and one unlisted extra → the whole phase refuses before deleting anything", async () => {
    const h = harness({ inventory: [row("alpha"), row("beta"), retired(), row("legacyThing")] });
    await buildJob(h);
    const e = await deployRefusal(h);
    assert.equal(e.code, "UNEXPECTED_REMOTE_FUNCTION");
    assert.match(e.message, /legacyThing/);
    assert.doesNotMatch(e.message, /createAdminUser/);
    assertNoMutation(h);
  });
});

describe("P1 — positive paths", () => {
  test("local preflight: gates in order, no Firebase call at all, manifest written, lock released", async () => {
    const h = harness();
    const r = await runDeploy({ argv: ["preflight", STAGING], deps: h.deps });
    assert.equal(r.ok, true);
    assertSequence(h.calls, ["lock.read", ...LOCAL_GATES, ...AFTER_LOCK, "git status", "fs.write .deploy/manifest-preflight-staging-", "lock.release"]);
    assert.equal(h.calls.some((c) => c.startsWith("firebase ")), false, "preflight reached the Firebase CLI");
    assert.equal(h.calls.some((c) => c.startsWith("firestore.")), false);
    assert.equal(h.calls.some((c) => c.includes("build/manifest.json")), false, "a local preflight wrote a CI build manifest");
    assertNoMutation(h);
  });

  test("prod preflight is allowed locally and stays read-free", async () => {
    const h = harness();
    const r = await runDeploy({ argv: ["preflight", "--project=mediexchange"], deps: h.deps });
    assert.equal(r.project, "mediexchange");
    assert.equal(h.calls.some((c) => c.startsWith("firebase ") || c.startsWith("firestore.")), false);
  });

  test("CI preflight deploy stage: read-only remote reads, no mutation, no proof access (REQ-3-PHASE-02)", async () => {
    const h = harness();
    await buildJob(h, "preflight");
    const r = await deployJob(h, "preflight");
    assert.equal(r.ok, true);
    const calls = h.stageCalls();
    assertSequence(calls, [...DEPLOY_INSTALL, "firebase functions:list", "localEndpoints",
      "inspect.hosting mediexchange-staging-admin", "inspect.hosting mediexchange-staging", "inspect.rules", "fs.write .deploy/promotion-preflight.json", "lock.release"]);
    assert.equal(calls.some((c) => c.startsWith("firestore.")), false, "preflight touched the proof document");
    assertNoMutation(h);
  });

  test("CI prod preflight deploy stage stays read-only although prod has no proof document", async () => {
    const h = harness({ files: { "functions/.env.mediexchange": "# none\n" } });
    const prodEnv = { ...CI_STAGING, PHARMAPP_DEPLOY_ENVIRONMENT: "production" };
    h.enterStage("build");
    h.deps.env = prodEnv;
    await runDeploy({ argv: ["preflight", "--project=mediexchange", "--stage=build"], deps: h.deps });
    h.enterStage("deploy");
    h.deps.env = { ...prodEnv, ...CREDS };
    const r = await runDeploy({ argv: ["preflight", "--project=mediexchange", "--stage=deploy"], deps: h.deps });
    assert.equal(r.project, "mediexchange");
    assert.ok(h.stageCalls().includes("firebase functions:list --project mediexchange --json"));
    assertNoMutation(h);
  });

  test("staging expand: build job builds with the defines, deploy job mutates in order and records the proof last", async () => {
    const h = harness();
    await buildJob(h);
    const build = h.calls.find((c) => c.startsWith("flutter pharmapp_unified build web"));
    for (const define of ["PHARMAPP_FIREBASE_PROJECT_ID=mediexchange-staging", "SANDBOX_UX=true",
      `PHARMAPP_FIREBASE_APP_ID=${WEB_VARS.PHARMAPP_STAGING_APP_APP_ID}`]) {
      assert.ok(build.includes(`--dart-define=${define}`), `missing --dart-define=${define}`);
    }
    for (const legacy of ["USE_STAGING", "STAGING_API_KEY", "FIREBASE_PROJECT_ID=", "USE_EMULATOR"]) {
      assert.equal(build.includes(`--dart-define=${legacy}`), false, `legacy define ${legacy} still passed`);
    }
    const info = JSON.parse(h.written.get(path.join(ROOT, "pharmapp_unified", "build", "web", "build-info.json")));
    assert.deepEqual(info, { project: "mediexchange-staging", sha: SHA, profile: "staging" });
    assertNoMutation(h);

    const r = await deployJob(h);
    assert.equal(r.ok, true);
    assert.deepEqual(h.mutations, [
      "firebase deploy --only firestore:indexes --project mediexchange-staging --non-interactive",
      "firebase deploy --only functions --project mediexchange-staging --non-interactive",
      "firebase deploy --only hosting:admin --project mediexchange-staging --non-interactive",
      "firebase deploy --only hosting:app --project mediexchange-staging --non-interactive",
      "firestore.setProof",
    ]);
    assertSequence(h.stageCalls(), ["firebase apps:sdkconfig", "localEndpoints", "firebase deploy --only firestore:indexes",
      "firebase deploy --only functions", "firebase functions:list", "fetch https://europe-west1-mediexchange-staging.cloudfunctions.net/health",
      "firebase deploy --only hosting:admin", "fetch https://mediexchange-staging-admin.web.app/",
      "firestore.setProof", "firestore.getProof", "fs.write .deploy/promotion-expand.json", "lock.release"]);
    const promotion = JSON.parse(h.written.get(path.join(STATE, "promotion-expand.json")));
    assert.deepEqual([promotion.sha, promotion.functionsArtifactHash, promotion.project], [SHA, HASH, "mediexchange-staging"]);
    assert.equal(h.isLocked(), false);
  });
});

describe("L5 — recette phase wiring and the receipt contract reads", () => {
  async function expanded() {
    const h = harness();
    await buildJob(h);
    await deployJob(h);
    return h;
  }

  test("staging recette: same remote checks as contract, then the recette io; its only write before sign-in is clearing the receipt", async () => {
    const h = await expanded();
    const before = h.mutations.length;
    await buildJob(h, "recette");
    const e = await deployRefusal(h, "recette");
    assert.equal(e.code, "RECETTE_SIGN_IN_FAILED");
    assertSequence(h.stageCalls(), ["npm --prefix functions run build", "hash.functions", "firestore.open", "firestore.getProof",
      "firebase functions:list", "fetch https://europe-west1-mediexchange-staging.cloudfunctions.net/health",
      "inspect.functions", "inspect.hosting", "recette.open staging", "recette.clearReceipt", "firestore.updateProof", "recette.signIn seller"]);
    assert.deepEqual(h.mutations.slice(before), ["firestore.updateProof"], "only the receipt was cleared");
    assert.equal(h.stageCalls().some((c) => c.startsWith("firebase deploy")), false);
    assert.equal(h.isLocked(), false, "the refusal released the lock");
  });

  // The receipt doors (clearReceipt / progress / receipt) are this test's
  // own, as in realDeps but with null instead of FieldValue.delete(); the
  // three realDeps lines are proven on staging only (L4).
  test("a recette that succeeds through runDeploy: receipt in the proof, promotion-recette.json, lock released, then contract finds this SHA's receipt", async () => {
    const h = await expanded();
    const w = recetteWorld();
    h.deps.recette = (profile, store) => ({
      ...recetteIo(w),
      clearReceipt: () => store.updateProof({ recette: null }),
      progress: (data) => store.updateProof({ recetteProgress: data }),
      receipt: (data) => store.updateProof({ recette: data }),
    });
    await buildJob(h, "recette");
    const r = await deployJob(h, "recette");
    assert.deepEqual([r.ok, r.phase], [true, "recette"]);
    const stored = (await h.deps.firestore(PROFILES.staging).getProof()).recette;
    assert.equal(stored.gitSha, SHA);
    assert.equal(w.proposals.get(stored.saleProposalId).status, "completed");
    const promotion = JSON.parse(h.written.get(path.join(STATE, "promotion-recette.json")));
    assert.deepEqual([promotion.phase, promotion.sha], ["recette", SHA]);
    assert.equal(h.isLocked(), false);
    assert.equal(h.stageCalls().some((c) => c.startsWith("firebase deploy")), false, "a recette deploys nothing");
    // contract gets past DEMO_RECETTE_MISSING (receipt of this SHA found) and
    // reads the named trades; the fake store has none, hence this refusal.
    // It does NOT prove contract accepts a real recette.
    await buildJob(h, "contract");
    assert.equal((await deployRefusal(h, "contract")).code, "SALE_RECETTE_INCOMPLETE");
  });

  test("contract without a recette receipt in the proof → DEMO_RECETTE_MISSING before the Rules deploy", async () => {
    const h = await expanded();
    const before = h.mutations.length;
    await buildJob(h, "contract");
    assert.equal((await deployRefusal(h, "contract")).code, "DEMO_RECETTE_MISSING");
    assert.equal(h.mutations.length, before);
  });

  test("contract with a receipt of another SHA → DEMO_RECETTE_MISSING (a local file no longer counts)", async () => {
    const h = await expanded();
    await h.deps.firestore(PROFILES.staging).updateProof({ recette: { gitSha: "b".repeat(40), saleProposalId: "sale1", exchangeProposalId: "exch1" } });
    h.deps.fs.writeText(path.join(STATE, `recette-${SHA.slice(0, 8)}.json`), JSON.stringify({ saleProposalId: "sale1", exchangeProposalId: "exch1" }));
    const before = h.mutations.length;
    await buildJob(h, "contract");
    assert.equal((await deployRefusal(h, "contract")).code, "DEMO_RECETTE_MISSING");
    assert.equal(h.mutations.length, before);
  });

  test("contract with this SHA's receipt reads the named trades from Firestore", async () => {
    const h = await expanded();
    await h.deps.firestore(PROFILES.staging).updateProof({ recette: { gitSha: SHA, saleProposalId: "sale1", exchangeProposalId: "exch1" } });
    const before = h.mutations.length;
    await buildJob(h, "contract");
    // The fake store has no such trades: the receipt was consumed, the trades refused.
    assert.equal((await deployRefusal(h, "contract")).code, "SALE_RECETTE_INCOMPLETE");
    assert.equal(h.mutations.length, before + 0);
  });
});

// First CI expand (run 50415782759, 19/12/2026): TOOL_MISSING on a working
// Flutter SDK. The official linux 3.35.3 archive ships the workspace config
// at <root>/.dart_tool/package_config.json, not under packages/flutter_tools.
describe("flutterRuntime — the official release archive layout is accepted", () => {
  const root = path.resolve("/opt/flutter");
  const p = (...xs) => path.join(root, ...xs);
  const dartLinux = p("bin", "cache", "dart-sdk", "bin", "dart");
  const snapshot = p("bin", "cache", "flutter_tools.snapshot");
  const launcherPackages = p("packages", "flutter_tools", ".dart_tool", "package_config.json");
  const existsIn = (files) => (x) => files.includes(x);

  test("dart + snapshot + root .dart_tool only (linux archive) → accepted, launcher's --packages path kept", () => {
    const r = flutterRuntime({ FLUTTER_ROOT: root }, "linux",
      existsIn([dartLinux, snapshot, p(".dart_tool", "package_config.json")]));
    assert.deepEqual(r, { root, dart: dartLinux, snapshot, packages: launcherPackages });
  });

  test("a missing Dart or a missing snapshot is still refused", () => {
    assert.equal(flutterRuntime({ FLUTTER_ROOT: root }, "linux", existsIn([snapshot, launcherPackages])), null);
    assert.equal(flutterRuntime({ FLUTTER_ROOT: root }, "linux", existsIn([dartLinux, launcherPackages])), null);
  });

  test("FLUTTER_ROOT unset or relative is refused", () => {
    assert.equal(flutterRuntime({}, "linux", () => true), null);
    assert.equal(flutterRuntime({ FLUTTER_ROOT: "flutter" }, "linux", () => true), null);
  });

  test("the tool is launched in the launcher's order: --packages, snapshot, then the command", () => {
    // Order matters and a smoke test cannot see it: the tool also accepts a
    // global --packages flag, so a swapped order still answers --version.
    assert.deepEqual(flutterToolArgs({ packages: "/p/pc.json", snapshot: "/s/t.snapshot" }, ["build", "web"]),
      ["--packages=/p/pc.json", "/s/t.snapshot", "build", "web"]);
  });

  test("Windows looks for dart.exe", () => {
    const dartExe = p("bin", "cache", "dart-sdk", "bin", "dart.exe");
    assert.equal(flutterRuntime({ FLUTTER_ROOT: root }, "win32", existsIn([dartLinux, snapshot])), null);
    assert.equal(flutterRuntime({ FLUTTER_ROOT: root }, "win32", existsIn([dartExe, snapshot]))?.dart, dartExe);
  });

  // Real SDK when one is installed (the CI build stage of expand sets
  // FLUTTER_ROOT): the tool is launched through realDeps().flutter.run, the
  // very function runDeploy uses for pub get and build web, with a
  // --packages file that does not exist — the state of a fresh archive
  // before the first pub get creates it.
  const real = flutterRuntime(process.env);
  test("the real SDK runs through realDeps().flutter.run with a non-existent --packages file",
    { skip: !real && "no FLUTTER_ROOT with dart and the tool snapshot" }, async () => {
      const homes = () => new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("pharmapp-firebase-home-")));
      const before = homes();
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "pharmapp-flutter-run-"));
      try {
        const deps = realDeps({ env: { ...process.env, FLUTTER_ROOT: real.root } });
        const absent = path.join(real.root, "no-such-dir", "package_config.json");
        assert.equal(fs.existsSync(absent), false);
        const r = await deps.flutter.run({ ...real, packages: absent }, ["--version"], { cwd, timeoutMs: 120_000 });
        assert.equal(r.ok, true, r.message);
        assert.match(r.stdout, /Flutter \d+\.\d+\.\d+/);
      } finally {
        fs.rmSync(cwd, { recursive: true, force: true });
        // realDeps makes an empty Firebase config home; remove the one it made.
        for (const n of homes()) if (!before.has(n)) fs.rmSync(path.join(os.tmpdir(), n), { recursive: true, force: true });
      }
    });
});
