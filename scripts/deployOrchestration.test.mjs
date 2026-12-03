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
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runDeploy, DeployRefusal, MUTATING_FIREBASE_COMMANDS } from "./deploy.mjs";
import { DEPLOY_WORKFLOW_REF } from "./deployProfiles.mjs";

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

const CI_STAGING = {
  GITHUB_ACTIONS: "true",
  GITHUB_WORKFLOW_REF: DEPLOY_WORKFLOW_REF,
  PHARMAPP_DEPLOY_ENVIRONMENT: "staging",
  PHARMAPP_DEPLOY_SHA: SHA,
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "must-never-reach-the-cli",
  GITHUB_TOKEN: "must-never-reach-the-cli",
};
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
} = {}) {
  const calls = [];
  const mutations = [];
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
    runNpm: async (_cli, args) => { calls.push(`npm ${args.join(" ")}`); return { ok: true, stdout: "" }; },
    resolveFirebaseCli: () => ({ ok: true, version: FIREBASE_VERSION, firebaseCli: "/firebase.js" }),
    runFirebase: async (_cli, args, opts) => {
      calls.push(`firebase ${args.join(" ")}`);
      assert.equal(opts?.env?.ACTIONS_ID_TOKEN_REQUEST_TOKEN, undefined, "OIDC request token leaked to the CLI");
      assert.equal(opts?.env?.GITHUB_TOKEN, undefined, "GITHUB_TOKEN leaked to the CLI");
      if (MUTATING_FIREBASE_COMMANDS.includes(args[0])) mutations.push(`firebase ${args.join(" ")}`);
      if (args[0] === "functions:list") return { ok: true, stdout: firebaseInventory() };
      if (args[0] === "apps:sdkconfig") {
        const appId = args[2];
        const key = appId === WEB_VARS.PHARMAPP_STAGING_APP_APP_ID ? WEB_VARS.PHARMAPP_STAGING_APP_API_KEY : WEB_VARS.PHARMAPP_STAGING_ADMIN_API_KEY;
        return { ok: true, stdout: sdkConfig(appId, key) };
      }
      return { ok: true, stdout: "" };
    },
    firebaseEnv: () => ({ PATH: "/bin", HOME: "/isolated" }),
    flutter: {
      runtime: () => ({ root: "/flutter" }),
      run: async (_rt, args, { cwd }) => { calls.push(`flutter ${path.basename(cwd)} ${args.join(" ")}`); return { ok: true }; },
    },
    hash: {
      functions: () => ({ hash: HASH, fileCount: 10 }),
      directory: () => HASH,
      file: () => INDEX_HEX,
    },
    exportedNames: () => EXPECTED,
    localEndpoints: async () => { calls.push("localEndpoints"); return endpoints; },
    fetch: async (url) => {
      calls.push(`fetch ${url}`);
      return {
        ok: true, status: 200,
        text: async () => "ok",
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    },
    firestore: () => ({
      getProof: async () => { calls.push("firestore.getProof"); return proof; },
      setProof: async (data) => { calls.push("firestore.setProof"); mutations.push("firestore.setProof"); proof = data; },
      updateProof: async (data) => { calls.push("firestore.updateProof"); mutations.push("firestore.updateProof"); proof = { ...proof, ...data }; },
      serverTimestamp: () => ({ toMillis: () => 1 }),
      proposalWithDelivery: async () => ({ proposal: null, delivery: null, ledger: [] }),
    }),
    remoteClient: () => ({ bucketVersioning: async () => true }),
    inspect: {
      functionSet: async (_c, names) => { calls.push(`inspect.functions ${names.join(",")}`); return names.map((name) => ({ name, revision: "r", uri: "https://x", source: { bucket: "b" }, artifactHash: HASH })); },
      compareRevisions: () => true,
      hosting: async (_c, site) => { calls.push(`inspect.hosting ${site}`); return { site, version: "v", artifactHash: HASH }; },
      rules: async () => { calls.push("inspect.rules"); return { ruleset: "projects/mediexchange-staging/rulesets/1" }; },
    },
  };
  return { deps, calls, mutations, written, isLocked: () => lockHeld !== null };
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

  test("two projects or two phases → ARGS_AMBIGUOUS, nothing called", async () => {
    for (const argv of [
      ["preflight", "--project=mediexchange-staging", "--project=mediexchange"],
      ["preflight", "expand", "--project=mediexchange-staging"],
    ]) {
      const h = harness();
      assert.equal((await refusal(argv, h)).code, "ARGS_AMBIGUOUS", argv.join(" "));
      assert.deepEqual(h.calls, []);
    }
  });

  test("phase unknown to the profile → PHASE_UNKNOWN (recette arrives with L5)", async () => {
    const h = harness({ env: CI_STAGING });
    assert.equal((await refusal(["recette", "--project=mediexchange-staging"], h)).code, "PHASE_UNKNOWN");
    assert.deepEqual(h.calls, []);
  });

  test("expand outside CI → NOT_IN_CI", async () => {
    const h = harness({ env: { ...WEB_VARS } });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "NOT_IN_CI");
    assert.deepEqual(h.calls, []);
  });

  test("CI but another workflow → WRONG_WORKFLOW", async () => {
    const h = harness({ env: { ...CI_STAGING, GITHUB_WORKFLOW_REF: "crepmaster/pharmapp/.github/workflows/ci.yml@refs/heads/main" } });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "WRONG_WORKFLOW");
    assert.deepEqual(h.calls, []);
  });

  test("CI but environment of another profile → WRONG_ENVIRONMENT", async () => {
    const h = harness({ env: { ...CI_STAGING, PHARMAPP_DEPLOY_ENVIRONMENT: "production" } });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "WRONG_ENVIRONMENT");
    assert.deepEqual(h.calls, []);
  });

  test("prod expand from the right workflow and environment → PHASE_NOT_ENABLED_FOR_PROFILE (D5)", async () => {
    const h = harness({ env: { ...CI_STAGING, PHARMAPP_DEPLOY_ENVIRONMENT: "production" } });
    assert.equal((await refusal(["expand", "--project=mediexchange"], h)).code, "PHASE_NOT_ENABLED_FOR_PROFILE");
    assert.deepEqual(h.calls, []);
  });

  for (const phase of ["contract", "verify"]) {
    test(`prod ${phase} → PHASE_NOT_ENABLED_FOR_PROFILE`, async () => {
      const h = harness({ env: { ...CI_STAGING, PHARMAPP_DEPLOY_ENVIRONMENT: "production" } });
      assert.equal((await refusal([phase, "--project=mediexchange"], h)).code, "PHASE_NOT_ENABLED_FOR_PROFILE");
      assertNoMutation(h);
    });
  }
});

describe("P1 — CI checkout identity", () => {
  test("HEAD is not the dispatched SHA → DEPLOY_SHA_MISMATCH after the clean-tree gate", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS }, headSha: "b".repeat(40) });
    const e = await refusal(["expand", "--project=mediexchange-staging"], h);
    assert.equal(e.code, "DEPLOY_SHA_MISMATCH");
    assertSequence(h.calls, ["lock.read", ...CI_GATES]);
    assertNoMutation(h);
  });

  test("dispatched SHA malformed → DEPLOY_SHA_INVALID", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS, PHARMAPP_DEPLOY_SHA: "main" } });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "DEPLOY_SHA_INVALID");
    assertNoMutation(h);
  });
});

describe("P1 — Functions env allowlist (L6, REQ-3-PROD-01)", () => {
  test("FUNCTIONS_EMULATOR in the staging env file → ENV_FORBIDDEN_KEY", async () => {
    const h = harness({ files: { "functions/.env.mediexchange-staging": "SANDBOX_ENABLED=true\nFUNCTIONS_EMULATOR=true\n" } });
    const e = await refusal(["preflight", "--project=mediexchange-staging"], h);
    assert.equal(e.code, "ENV_FORBIDDEN_KEY");
    assertSequence(h.calls, ["lock.read", ...LOCAL_GATES]);
    assert.equal(h.calls.includes("lock.acquire"), false);
    assertNoMutation(h);
  });

  test("FUNCTIONS_EMULATOR in the generic .env (loaded for every project) → ENV_FORBIDDEN_KEY", async () => {
    const h = harness({ files: { "functions/.env": "FUNCTIONS_EMULATOR=true\n" } });
    assert.equal((await refusal(["preflight", "--project=mediexchange-staging"], h)).code, "ENV_FORBIDDEN_KEY");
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
    assert.equal((await refusal(["preflight", "--project=mediexchange-staging"], h)).code, "ENV_KEY_NOT_ALLOWED");
  });

  test("staging without SANDBOX_ENABLED → ENV_REQUIRED_MISSING", async () => {
    const h = harness({ files: { "functions/.env.mediexchange-staging": null } });
    assert.equal((await refusal(["preflight", "--project=mediexchange-staging"], h)).code, "ENV_REQUIRED_MISSING");
  });
});

describe("P1 — web configuration (D12, REQ-3-PROD-02)", () => {
  test("expand without the repository variables → WEB_CONFIG_MISSING before the lock", async () => {
    const h = harness({ env: { ...CI_STAGING } });
    const e = await refusal(["expand", "--project=mediexchange-staging"], h);
    assert.equal(e.code, "WEB_CONFIG_MISSING");
    assertSequence(h.calls, ["lock.read", ...CI_GATES]);
    assert.equal(h.calls.includes("lock.acquire"), false);
    assertNoMutation(h);
  });

  test("app id and sender id disagree → WEB_CONFIG_INVALID", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS, PHARMAPP_STAGING_APP_SENDER_ID: "999" } });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "WEB_CONFIG_INVALID");
    assertNoMutation(h);
  });

  test("an API key not registered on the target project (e.g. another project's) → WEB_SDK_CONFIG_MISMATCH before any build", async () => {
    // Architect review L8 D1: project id, defines and build-info would all say
    // the right project; only the key is foreign. The target project's
    // registered app config (apps:sdkconfig) is the authority.
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS, PHARMAPP_STAGING_ADMIN_API_KEY: "AIzaForeignKeyForTestsOnly0000000000" } });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "WEB_SDK_CONFIG_MISMATCH");
    assert.ok(h.calls.some((c) => c.startsWith("firebase apps:sdkconfig")), "the registered config was not consulted");
    assert.equal(h.calls.some((c) => c.startsWith("flutter")), false, "a web build ran with a foreign key");
    assertNoMutation(h);
  });
});

describe("P1 — remote inventory refusals (REQ-3-DEL-01/02) come before any mutation", () => {
  const expand = (opts) => harness({ env: { ...CI_STAGING, ...WEB_VARS }, ...opts });
  const BEFORE_MUTATION = ["lock.read", ...CI_GATES, ...AFTER_LOCK, "firebase apps:sdkconfig",
    "flutter admin_panel pub get", "flutter admin_panel build web", "fs.write admin_panel/build/web/build-info.json",
    "flutter pharmapp_unified pub get", "flutter pharmapp_unified build web",
    "firebase functions:list", "inspect.functions", "inspect.rules"];

  test("a remote Function absent from this commit and not allowlisted → UNEXPECTED_REMOTE_FUNCTION", async () => {
    const h = expand({ inventory: [row("alpha"), row("beta"), row("legacyThing")] });
    const e = await refusal(["expand", "--project=mediexchange-staging"], h);
    assert.equal(e.code, "UNEXPECTED_REMOTE_FUNCTION");
    assert.match(e.message, /legacyThing/);
    assertSequence(h.calls, BEFORE_MUTATION);
    assertNoMutation(h);
    assert.equal(h.isLocked(), false, "the refusal must release the lock it owns");
  });

  test("an expected Function deployed on another platform → UNSAFE_MIGRATION_REQUIRED", async () => {
    const h = expand({ inventory: [row("alpha", { platform: "gcfv1" }), row("beta")] });
    const e = await refusal(["expand", "--project=mediexchange-staging"], h);
    assert.equal(e.code, "UNSAFE_MIGRATION_REQUIRED");
    assertSequence(h.calls, [...BEFORE_MUTATION, "localEndpoints"]);
    assertNoMutation(h);
  });

  test("an expected Function with another trigger family → UNSAFE_MIGRATION_REQUIRED", async () => {
    const trig = row("beta");
    delete trig.callableTrigger;
    trig.httpsTrigger = {};
    const h = expand({ inventory: [row("alpha"), trig] });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "UNSAFE_MIGRATION_REQUIRED");
    assertNoMutation(h);
  });

  test("an expected Function in another region → UNSAFE_MIGRATION_REQUIRED", async () => {
    const h = expand({ inventory: [row("alpha", { region: "us-central1" }), row("beta")] });
    assert.equal((await refusal(["expand", "--project=mediexchange-staging"], h)).code, "UNSAFE_MIGRATION_REQUIRED");
    assertNoMutation(h);
  });
});

describe("P1 — positive paths", () => {
  test("local preflight: gates in order, no Firebase call at all, manifest written, lock released", async () => {
    const h = harness();
    const r = await runDeploy({ argv: ["preflight", "--project=mediexchange-staging"], deps: h.deps });
    assert.equal(r.ok, true);
    assertSequence(h.calls, ["lock.read", ...LOCAL_GATES, ...AFTER_LOCK, "git status", "fs.write .deploy/manifest-preflight-staging-", "lock.release"]);
    assert.equal(h.calls.some((c) => c.startsWith("firebase ")), false, "preflight reached the Firebase CLI");
    assert.equal(h.calls.some((c) => c.startsWith("firestore.")), false);
    assertNoMutation(h);
  });

  test("prod preflight is allowed locally and stays read-free", async () => {
    const h = harness();
    const r = await runDeploy({ argv: ["preflight", "--project=mediexchange"], deps: h.deps });
    assert.equal(r.project, "mediexchange");
    assert.equal(h.calls.some((c) => c.startsWith("firebase ") || c.startsWith("firestore.")), false);
  });

  test("staging expand: defines, build-info, mutation order, proof written last", async () => {
    const h = harness({ env: { ...CI_STAGING, ...WEB_VARS } });
    const r = await runDeploy({ argv: ["expand", "--project=mediexchange-staging"], deps: h.deps });
    assert.equal(r.ok, true);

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

    assert.deepEqual(h.mutations, [
      "firebase deploy --only firestore:indexes --project mediexchange-staging --non-interactive",
      "firebase deploy --only functions --project mediexchange-staging --non-interactive",
      "firebase deploy --only hosting:admin --project mediexchange-staging --non-interactive",
      "firebase deploy --only hosting:app --project mediexchange-staging --non-interactive",
      "firestore.setProof",
    ]);
    assertSequence(h.calls, ["localEndpoints", "firebase deploy --only firestore:indexes",
      "firebase deploy --only functions", "firebase functions:list", "fetch https://europe-west1-mediexchange-staging.cloudfunctions.net/health",
      "firebase deploy --only hosting:admin", "fetch https://mediexchange-staging-admin.web.app/",
      "firestore.setProof", "firestore.getProof", "lock.release"]);
    assert.equal(h.isLocked(), false);
  });
});
