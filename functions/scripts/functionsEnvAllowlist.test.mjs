/**
 * Step-3 contract, L6 / proof P12 — allowlist of the versioned Functions env
 * files, run by `ci.yml` (`npm run test:barrier`) on every push and PR.
 *
 * This is the only OPPOSABLE control (the husky pre-commit can be skipped):
 * a tracked `functions/.env*` that carries a key outside the profile
 * allowlist, a wrong value, FUNCTIONS_EMULATOR, or that firebase-tools would
 * load for no profile, turns CI red.
 *
 * The decision is NOT re-implemented here: it is `checkFunctionsEnv` from
 * scripts/deployChecks.mjs over `PROFILES`, the same code the deployer runs.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PROFILES } from "../../scripts/deployProfiles.mjs";
import { checkFunctionsEnv } from "../../scripts/deployChecks.mjs";

const FUNCTIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = path.resolve(FUNCTIONS_DIR, "..");

/** Tracked `functions/.env*` files: what CI's checkout actually contains. */
function trackedEnvFiles() {
  const out = execFileSync("git", ["ls-files", "-z", "--", "functions"], { cwd: REPO, encoding: "utf8" });
  return out
    .split("\0")
    .filter(Boolean)
    .map((p) => p.replace(/^functions\//, ""))
    .filter((p) => !p.includes("/") && /^\.env(\..+)?$/.test(p));
}

const KNOWN = new Set([...Object.values(PROFILES).flatMap((p) => p.functionsEnvFiles), ".env.example"]);

function filesFor(profile, read) {
  return Object.fromEntries(profile.functionsEnvFiles.map((name) => [name, read(name)]));
}

const readTracked = (tracked) => (name) =>
  tracked.includes(name) ? fs.readFileSync(path.join(FUNCTIONS_DIR, name), "utf8") : null;

describe("L6 — tracked functions/.env* files obey the profile allowlists", () => {
  const tracked = trackedEnvFiles();

  test("the two versioned files are tracked (otherwise this test checks nothing)", () => {
    assert.ok(tracked.includes(".env.mediexchange-staging"), "functions/.env.mediexchange-staging is not tracked");
    assert.ok(tracked.includes(".env.mediexchange"), "functions/.env.mediexchange is not tracked");
  });

  test("no tracked env file is one that no profile accounts for", () => {
    const stray = tracked.filter((name) => !KNOWN.has(name));
    assert.deepEqual(stray, [], "tracked functions/.env file outside every profile");
  });

  for (const profile of Object.values(PROFILES)) {
    test(`profile '${profile.name}': the tracked files pass checkFunctionsEnv`, () => {
      const r = checkFunctionsEnv({ files: filesFor(profile, readTracked(tracked)), profile });
      assert.equal(r.ok, true, `${r.code}: ${r.message}`);
      assert.deepEqual(r.env, { ...profile.functionsEnv });
    });
  }
});

describe("L6 — the check bites (planted content, same reader, same decision)", () => {
  // Each probe replaces ONE tracked file's text and must turn the verdict red.
  const tracked = trackedEnvFiles();
  const withText = (name, text) => (n) => (n === name ? text : readTracked(tracked)(n));
  const cases = [
    ["prod", ".env.mediexchange", "SANDBOX_ENABLED=true\n", "ENV_KEY_NOT_ALLOWED"],
    ["prod", ".env.mediexchange", "STRIPE_SECRET=sk_live_x\n", "ENV_KEY_NOT_ALLOWED"],
    ["staging", ".env.mediexchange-staging", "SANDBOX_ENABLED=true\nAPI_KEY=x\n", "ENV_KEY_NOT_ALLOWED"],
    ["staging", ".env.mediexchange-staging", "SANDBOX_ENABLED=true\nFUNCTIONS_EMULATOR=true\n", "ENV_FORBIDDEN_KEY"],
    ["staging", ".env.mediexchange-staging", "# emptied\n", "ENV_REQUIRED_MISSING"],
    ["staging", ".env", "SANDBOX_ENABLED=true\n", "ENV_GENERIC_FILE_KEY"],
    ["prod", ".env", "FUNCTIONS_EMULATOR=true\n", "ENV_FORBIDDEN_KEY"],
    // The alias file next to the tracked project file: firebase-tools would
    // refuse it mid-deploy, the check refuses it first.
    ["prod", ".env.prod", "# alias file\n", "ENV_AMBIGUOUS_PROJECT_FILES"],
    ["staging", ".env.staging", "SANDBOX_ENABLED=true\n", "ENV_AMBIGUOUS_PROJECT_FILES"],
  ];
  for (const [name, file, text, code] of cases) {
    test(`${name}: ${file} = ${JSON.stringify(text)} → ${code}`, () => {
      const profile = PROFILES[name];
      assert.equal(checkFunctionsEnv({ files: filesFor(profile, withText(file, text)), profile }).code, code);
    });
  }
});
