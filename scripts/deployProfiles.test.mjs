/**
 * Step-3 contract (docs/release/CONTRACT_STEP3_DEPLOY_GHA.md), lots L1 / L6 /
 * L8 / GHA-04: the profile data and the pure checks that consume it.
 *
 * Every refusal test is paired with a positive case built from the SAME
 * fixture minus the offending element, so a check that refuses everything
 * cannot pass this file.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  PROFILES, profileForProject, knownProjectIds, ALL_PHASES, DEPLOY_WORKFLOW_REF,
  FORBIDDEN_WEB_DEFINES, WEB_INIT_DEFINES, MIN_DEPLOYER_SHA,
} from "./deployProfiles.mjs";
import {
  checkProject, checkPhase, checkRunContext, checkRemotePhaseEnabled, parseEnvFile,
  checkFunctionsEnv, checkWebDefines, checkDeletionPlan, checkMigrationSafety,
  checkCiCheckout, checkNoCiDrift,
} from "./deployChecks.mjs";
import { checkRemoteFunctionEnv } from "./deployRemoteProof.mjs";
import { firebaseChildEnv, FIREBASE_CHILD_ENV_ALLOWLIST } from "./deployRunner.mjs";

const { staging, prod } = PROFILES;

// ---------------------------------------------------------------------------
describe("profile invariants (L1)", () => {
  test("exactly two profiles, resolved by exact project id only", () => {
    assert.deepEqual(knownProjectIds().sort(), ["mediexchange", "mediexchange-staging"]);
    assert.equal(profileForProject("mediexchange"), prod);
    assert.equal(profileForProject("mediexchange-staging"), staging);
    for (const near of ["MEDIEXCHANGE", "mediexchange ", "mediexchange-stagin", "staging", "prod", "", undefined, null]) {
      assert.equal(profileForProject(near), null, `resolved '${near}'`);
    }
  });

  test("profiles and their nested data are frozen", () => {
    for (const p of [staging, prod]) {
      assert.ok(Object.isFrozen(p));
      for (const k of ["phases", "hosting", "functionsEnvFiles", "functionsEnv", "remoteFunctionsEnv",
        "webBehaviourDefines", "webConfigEnvPrefix", "allowedDeletions"]) {
        assert.ok(Object.isFrozen(p[k]), `${p.name}.${k} is mutable`);
      }
      for (const site of p.hosting) assert.ok(Object.isFrozen(site));
    }
  });

  test("no value of one profile names the other's project", () => {
    const text = (p) => JSON.stringify(p);
    // "mediexchange" is a prefix of "mediexchange-staging": compare whole tokens.
    const tokens = (p) => text(p).match(/[A-Za-z0-9-]+/g);
    assert.equal(tokens(prod).includes("mediexchange-staging"), false);
    assert.equal(tokens(staging).includes("mediexchange"), false);
  });

  test("prod: closed remote phases, no sandbox, no proof location, no deletion (D5, DEL-03)", () => {
    assert.equal(prod.remotePhasesEnabled, false);
    assert.equal(prod.proofDocId, null);
    assert.deepEqual(prod.functionsEnv, {});
    assert.deepEqual(prod.remoteFunctionsEnv, { SANDBOX_ENABLED: null });
    assert.deepEqual(prod.webBehaviourDefines, {});
    assert.deepEqual(prod.allowedDeletions, []);
    assert.equal(prod.githubEnvironment, "production");
  });

  test("staging: the sandbox is declared on both sides, consistently", () => {
    assert.deepEqual(staging.functionsEnv, { SANDBOX_ENABLED: "true" });
    assert.deepEqual(staging.remoteFunctionsEnv, { SANDBOX_ENABLED: "true" });
    assert.deepEqual(staging.webBehaviourDefines, { SANDBOX_UX: "true" });
    assert.deepEqual(staging.allowedDeletions, []);
  });

  test("each profile loads the env files firebase-tools reads for ITS project and alias", () => {
    assert.deepEqual(staging.functionsEnvFiles, [".env", ".env.mediexchange-staging", ".env.staging"]);
    assert.deepEqual(prod.functionsEnvFiles, [".env", ".env.mediexchange", ".env.prod"]);
  });

  test("hosting sites are distinct across profiles and each URL matches its site", () => {
    const all = [...staging.hosting, ...prod.hosting];
    assert.equal(new Set(all.map((s) => s.site)).size, all.length);
    for (const s of all) assert.equal(s.url, `https://${s.site}.web.app/`);
    for (const p of [staging, prod]) {
      assert.deepEqual(p.hosting.map((s) => s.name), ["admin", "app"]);
      assert.match(p.healthUrl, new RegExp(`^https://europe-west1-${p.projectId}\\.cloudfunctions\\.net/health$`));
    }
  });

  test("phases are a subset of ALL_PHASES; the workflow ref is pinned to main; MIN_DEPLOYER_SHA unset", () => {
    for (const p of [staging, prod]) for (const ph of p.phases) assert.ok(ALL_PHASES.includes(ph));
    assert.equal(DEPLOY_WORKFLOW_REF, "crepmaster/pharmapp/.github/workflows/deploy.yml@refs/heads/main");
    assert.equal(MIN_DEPLOYER_SHA, null);
  });

  test("checkProject refuses an unknown project and returns the profile otherwise", () => {
    assert.equal(checkProject("mediexchange-dev").code, "PROFILE_UNKNOWN");
    assert.equal(checkProject(undefined).code, "PROJECT_MISSING");
    assert.equal(checkProject("mediexchange").profile, prod);
    assert.equal(checkPhase("recette", prod).code, "PHASE_UNKNOWN");
    assert.equal(checkPhase("expand", prod).ok, true);
  });
});

// ---------------------------------------------------------------------------
describe("REQ-3-RUN-01 / D5 — run context", () => {
  const ciEnv = (p) => ({ GITHUB_ACTIONS: "true", GITHUB_WORKFLOW_REF: DEPLOY_WORKFLOW_REF, PHARMAPP_DEPLOY_ENVIRONMENT: p.githubEnvironment });

  test("preflight is allowed anywhere", () => {
    assert.equal(checkRunContext({ phase: "preflight", profile: prod, env: {} }).ok, true);
  });

  test("a remote phase passes only with all three CI variables right", () => {
    for (const p of [staging, prod]) assert.equal(checkRunContext({ phase: "expand", profile: p, env: ciEnv(p) }).ok, true);
  });

  test("each variable wrong, alone, refuses with its own code", () => {
    const base = ciEnv(staging);
    const cases = [
      [{ ...base, GITHUB_ACTIONS: undefined }, "NOT_IN_CI"],
      [{ ...base, GITHUB_ACTIONS: "1" }, "NOT_IN_CI"],
      [{ ...base, GITHUB_WORKFLOW_REF: DEPLOY_WORKFLOW_REF.replace("main", "feature") }, "WRONG_WORKFLOW"],
      [{ ...base, GITHUB_WORKFLOW_REF: "crepmaster/pharmapp/.github/workflows/ci.yml@refs/heads/main" }, "WRONG_WORKFLOW"],
      [{ ...base, PHARMAPP_DEPLOY_ENVIRONMENT: "production" }, "WRONG_ENVIRONMENT"],
      [{ ...base, PHARMAPP_DEPLOY_ENVIRONMENT: undefined }, "WRONG_ENVIRONMENT"],
    ];
    for (const [env, code] of cases) assert.equal(checkRunContext({ phase: "expand", profile: staging, env }).code, code);
  });

  test("prod remote phases are closed; staging ones open; preflight always open", () => {
    for (const phase of ["expand", "contract", "verify"]) {
      assert.equal(checkRemotePhaseEnabled({ phase, profile: prod }).code, "PHASE_NOT_ENABLED_FOR_PROFILE");
      assert.equal(checkRemotePhaseEnabled({ phase, profile: staging }).ok, true);
    }
    assert.equal(checkRemotePhaseEnabled({ phase: "preflight", profile: prod }).ok, true);
  });
});

// ---------------------------------------------------------------------------
describe("REQ-3-PROD-01 / L6 — functions env files", () => {
  test("parseEnvFile: comments, blanks, quotes, trailing comments", () => {
    const r = parseEnvFile("# c\n\nA=1\nB = \"x y\"\nC='z'\nD=v # note\r\n", "t");
    assert.deepEqual(r.entries, { A: "1", B: "x y", C: "z", D: "v" });
  });

  test("parseEnvFile refuses what it cannot read exactly", () => {
    assert.equal(parseEnvFile("export A=1", "t").code, "ENV_UNPARSABLE");
    assert.equal(parseEnvFile("A", "t").code, "ENV_UNPARSABLE");
    assert.equal(parseEnvFile("A=1\nA=1", "t").code, "ENV_DUPLICATE_KEY");
  });

  const stagingOk = { ".env.mediexchange-staging": "SANDBOX_ENABLED=true\n" };

  test("positive: staging with the project file; prod with nothing or comments only", () => {
    assert.deepEqual(checkFunctionsEnv({ files: stagingOk, profile: staging }).env, { SANDBOX_ENABLED: "true" });
    assert.equal(checkFunctionsEnv({ files: { ".env.staging": "SANDBOX_ENABLED=true" }, profile: staging }).ok, true);
    assert.equal(checkFunctionsEnv({ files: {}, profile: prod }).ok, true);
    assert.equal(checkFunctionsEnv({ files: { ".env.mediexchange": "# no keys in prod\n", ".env": null }, profile: prod }).ok, true);
  });

  test("refusals, each from a fixture that is otherwise valid", () => {
    const cases = [
      [staging, { ...stagingOk, ".env": "FUNCTIONS_EMULATOR=true" }, "ENV_FORBIDDEN_KEY"],
      [prod, { ".env.prod": "FUNCTIONS_EMULATOR=true" }, "ENV_FORBIDDEN_KEY"],
      [prod, { ".env.mediexchange": "SANDBOX_ENABLED=true" }, "ENV_KEY_NOT_ALLOWED"],
      [prod, { ".env.prod": "SANDBOX_ENABLED=false" }, "ENV_KEY_NOT_ALLOWED"],
      [staging, { ".env.mediexchange-staging": "SANDBOX_ENABLED=true\nOTHER=1" }, "ENV_KEY_NOT_ALLOWED"],
      [staging, { ...stagingOk, ".env.staging": "SANDBOX_ENABLED=true" }, "ENV_AMBIGUOUS_PROJECT_FILES"],
      [staging, { ...stagingOk, ".env.staging": "" }, "ENV_AMBIGUOUS_PROJECT_FILES"],
      [prod, { ".env.mediexchange": "", ".env.prod": "# c" }, "ENV_AMBIGUOUS_PROJECT_FILES"],
      [staging, { ".env": "SANDBOX_ENABLED=true" }, "ENV_GENERIC_FILE_KEY"],
      [staging, { ".env.mediexchange-staging": "SANDBOX_ENABLED=TRUE" }, "ENV_VALUE_MISMATCH"],
      [staging, { ".env.mediexchange-staging": "SANDBOX_ENABLED=1" }, "ENV_VALUE_MISMATCH"],
      [staging, {}, "ENV_REQUIRED_MISSING"],
      [staging, { ".env.mediexchange-staging": "# commented\n" }, "ENV_REQUIRED_MISSING"],
      [staging, { ".env.mediexchange-staging": "SANDBOX_ENABLED true" }, "ENV_UNPARSABLE"],
    ];
    for (const [profile, files, code] of cases) {
      assert.equal(checkFunctionsEnv({ files, profile }).code, code, JSON.stringify(files));
    }
  });

  test("a file not in the profile's list is never read (the other project's file is irrelevant)", () => {
    // `.env.mediexchange-staging` is not a prod file: firebase-tools does not load it for prod.
    assert.equal(checkFunctionsEnv({ files: { ".env.mediexchange-staging": "SANDBOX_ENABLED=true" }, profile: prod }).ok, true);
  });
});

// ---------------------------------------------------------------------------
describe("REQ-3-PROD-02 / L8 — web build defines", () => {
  const init = (projectId) => ({
    PHARMAPP_FIREBASE_PROJECT_ID: projectId,
    PHARMAPP_FIREBASE_API_KEY: "k",
    PHARMAPP_FIREBASE_APP_ID: "1:2:web:3",
    PHARMAPP_FIREBASE_SENDER_ID: "2",
  });
  const stagingDefines = { ...init("mediexchange-staging"), SANDBOX_UX: "true" };
  const prodDefines = init("mediexchange");

  test("positive: each profile's exact set", () => {
    assert.equal(checkWebDefines({ defines: stagingDefines, profile: staging }).ok, true);
    assert.equal(checkWebDefines({ defines: prodDefines, profile: prod }).ok, true);
  });

  test("SANDBOX_UX in prod is refused, whatever its value", () => {
    for (const v of ["true", "false", ""]) {
      assert.equal(checkWebDefines({ defines: { ...prodDefines, SANDBOX_UX: v }, profile: prod }).code, "WEB_DEFINE_NOT_ALLOWED");
    }
  });

  test("staging without SANDBOX_UX=true is refused", () => {
    const { SANDBOX_UX, ...without } = stagingDefines;
    assert.equal(checkWebDefines({ defines: without, profile: staging }).code, "WEB_DEFINE_MISMATCH");
    assert.equal(checkWebDefines({ defines: { ...stagingDefines, SANDBOX_UX: "false" }, profile: staging }).code, "WEB_DEFINE_MISMATCH");
  });

  test("every forbidden define is refused in both profiles", () => {
    for (const name of FORBIDDEN_WEB_DEFINES) {
      assert.equal(checkWebDefines({ defines: { ...prodDefines, [name]: "x" }, profile: prod }).code, "WEB_DEFINE_FORBIDDEN", name);
      assert.equal(checkWebDefines({ defines: { ...stagingDefines, [name]: "x" }, profile: staging }).code, "WEB_DEFINE_FORBIDDEN", name);
    }
  });

  test("every init define is required, empty or blank counts as missing", () => {
    for (const name of WEB_INIT_DEFINES) {
      const { [name]: _, ...without } = prodDefines;
      assert.equal(checkWebDefines({ defines: without, profile: prod }).code, "WEB_DEFINE_MISSING", name);
      assert.equal(checkWebDefines({ defines: { ...prodDefines, [name]: "  " }, profile: prod }).code, "WEB_DEFINE_MISSING", name);
    }
  });

  test("the init project id must be the profile's, exactly", () => {
    assert.equal(checkWebDefines({ defines: init("mediexchange-staging"), profile: prod }).code, "WEB_PROJECT_MISMATCH");
    assert.equal(checkWebDefines({ defines: { ...init("mediexchange"), SANDBOX_UX: "true" }, profile: staging }).code, "WEB_PROJECT_MISMATCH");
    assert.equal(checkWebDefines({ defines: init("Mediexchange"), profile: prod }).code, "WEB_PROJECT_MISMATCH");
  });

  test("another profile's project id in any value is refused, but not a mere prefix", () => {
    assert.equal(
      checkWebDefines({ defines: { ...prodDefines, PHARMAPP_FIREBASE_APP_ID: "mediexchange-staging" }, profile: prod }).code,
      "WEB_FOREIGN_PROJECT"
    );
    assert.equal(
      checkWebDefines({ defines: { ...stagingDefines, PHARMAPP_FIREBASE_API_KEY: "x mediexchange.firebaseapp.com" }, profile: staging }).code,
      "WEB_FOREIGN_PROJECT"
    );
    // "mediexchange-staging" contains "mediexchange" only as a prefix: not foreign.
    assert.equal(checkWebDefines({ defines: stagingDefines, profile: staging }).ok, true);
  });

  test("another profile's Hosting site id is refused too (architect review MINEUR 4)", () => {
    for (const v of ["https://app-mediexchange.web.app", "mediexchange-76872"]) {
      assert.equal(
        checkWebDefines({ defines: { ...stagingDefines, PHARMAPP_FIREBASE_API_KEY: v }, profile: staging }).code,
        "WEB_FOREIGN_PROJECT", v
      );
    }
    assert.equal(
      checkWebDefines({ defines: { ...prodDefines, PHARMAPP_FIREBASE_API_KEY: "mediexchange-staging-admin" }, profile: prod }).code,
      "WEB_FOREIGN_PROJECT"
    );
    // The profile's OWN sites are not foreign.
    assert.equal(checkWebDefines({ defines: { ...prodDefines, PHARMAPP_FIREBASE_API_KEY: "app-mediexchange" }, profile: prod }).ok, true);
  });

  test("an unknown define is refused", () => {
    assert.equal(checkWebDefines({ defines: { ...prodDefines, DEBUG: "1" }, profile: prod }).code, "WEB_DEFINE_NOT_ALLOWED");
  });
});

// ---------------------------------------------------------------------------
describe("REQ-3-DEL-01 / DEL-02 — deletion plan and migration safety", () => {
  const row = (name, extra = {}) => ({
    id: name, platform: "gcfv2", region: "europe-west1", httpsTrigger: {}, ...extra,
  });
  const withDeletions = Object.freeze({ ...staging, allowedDeletions: Object.freeze(["oldFn"]) });

  test("the exact expected set passes with no deletion", () => {
    const r = checkDeletionPlan({ response: { result: [row("a"), row("b")] }, expectedNames: ["a", "b"], profile: prod });
    assert.deepEqual(r.deletions, []);
  });

  test("an unexpected remote Function refuses, listing it", () => {
    const r = checkDeletionPlan({ response: { result: [row("a"), row("ghost")] }, expectedNames: ["a"], profile: prod });
    assert.equal(r.code, "UNEXPECTED_REMOTE_FUNCTION");
    assert.match(r.message, /ghost/);
  });

  test("a full resource path name is reduced to its last segment", () => {
    const r = checkDeletionPlan({
      response: { result: [row("projects/p/locations/europe-west1/functions/a")] }, expectedNames: ["a"], profile: prod,
    });
    assert.equal(r.ok, true);
  });

  test("positive: an allow-listed extra is planned for deletion; one not listed still refuses", () => {
    const ok = checkDeletionPlan({ response: { result: [row("a"), row("oldFn")] }, expectedNames: ["a"], profile: withDeletions });
    assert.deepEqual(ok.deletions, ["oldFn"]);
    const ko = checkDeletionPlan({ response: { result: [row("a"), row("oldFn"), row("x")] }, expectedNames: ["a"], profile: withDeletions });
    assert.equal(ko.code, "UNEXPECTED_REMOTE_FUNCTION");
    assert.doesNotMatch(ko.message, /oldFn/);
  });

  test("unreadable inventories refuse", () => {
    for (const response of [null, {}, { result: "x" }, { result: [{}] }]) {
      assert.equal(checkDeletionPlan({ response, expectedNames: ["a"], profile: prod }).code, "FUNCTIONS_REMOTE_UNREADABLE");
    }
    assert.equal(checkDeletionPlan({ response: { result: [] }, expectedNames: [], profile: prod }).code, "FUNCTIONS_REMOTE_UNREADABLE");
  });

  const local = { a: { platform: "gcfv2", region: "europe-west1", kind: "httpsTrigger" } };

  test("migration: identical endpoint passes; a remote-only name is DEL-01's business", () => {
    assert.equal(checkMigrationSafety({ response: { result: [row("a"), row("z")] }, localEndpoints: local, profile: prod }).ok, true);
  });

  test("migration: platform, region or trigger change each refuse", () => {
    const cases = [
      row("a", { platform: "gcfv1" }),
      row("a", { region: "us-central1" }),
      { id: "a", platform: "gcfv2", region: "europe-west1", callableTrigger: {} },
    ];
    for (const r of cases) {
      assert.equal(checkMigrationSafety({ response: { result: [r] }, localEndpoints: local, profile: prod }).code,
        "UNSAFE_MIGRATION_REQUIRED", JSON.stringify(r));
    }
  });

  test("migration: a local endpoint outside the profile region refuses even if remote matches", () => {
    const off = { a: { platform: "gcfv2", region: "us-central1", kind: "httpsTrigger" } };
    assert.equal(checkMigrationSafety({ response: { result: [row("a", { region: "us-central1" })] }, localEndpoints: off, profile: prod }).code,
      "UNSAFE_MIGRATION_REQUIRED");
  });
});

// ---------------------------------------------------------------------------
describe("CI checkout (PROMO-06)", () => {
  const sha = "a".repeat(40);
  test("exact 40-hex SHA required and matched", () => {
    assert.equal(checkCiCheckout({ headSha: sha, expectedSha: sha }).ok, true);
    assert.equal(checkCiCheckout({ headSha: sha, expectedSha: "a".repeat(39) }).code, "DEPLOY_SHA_INVALID");
    assert.equal(checkCiCheckout({ headSha: sha, expectedSha: "A".repeat(40) }).code, "DEPLOY_SHA_INVALID");
    assert.equal(checkCiCheckout({ headSha: sha, expectedSha: undefined }).code, "DEPLOY_SHA_INVALID");
    assert.equal(checkCiCheckout({ headSha: "b".repeat(40), expectedSha: sha }).code, "DEPLOY_SHA_MISMATCH");
  });
  test("drift: dirty or moved refuses", () => {
    assert.equal(checkNoCiDrift({ initialSha: sha, finalStatus: "", finalSha: sha }).ok, true);
    assert.equal(checkNoCiDrift({ initialSha: sha, finalStatus: "?? x", finalSha: sha }).code, "GIT_DRIFT_DIRTY");
    assert.equal(checkNoCiDrift({ initialSha: sha, finalStatus: "", finalSha: "b".repeat(40) }).code, "GIT_DRIFT_HEAD_MOVED");
  });
});

// ---------------------------------------------------------------------------
describe("remote runtime env of deployed Functions", () => {
  test("staging requires SANDBOX_ENABLED=true; prod requires it ABSENT", () => {
    assert.doesNotThrow(() => checkRemoteFunctionEnv({ name: "f", sandboxEnabled: "true" }, staging.remoteFunctionsEnv));
    assert.throws(() => checkRemoteFunctionEnv({ name: "f", sandboxEnabled: undefined }, staging.remoteFunctionsEnv), /SANDBOX_ENABLED/);
    assert.doesNotThrow(() => checkRemoteFunctionEnv({ name: "f", sandboxEnabled: null }, prod.remoteFunctionsEnv));
    for (const v of ["true", "false", ""]) {
      assert.throws(() => checkRemoteFunctionEnv({ name: "f", sandboxEnabled: v }, prod.remoteFunctionsEnv), /SANDBOX_ENABLED/);
    }
  });
  test("an unsupported key fails loudly rather than being skipped", () => {
    assert.throws(() => checkRemoteFunctionEnv({ name: "f" }, { OTHER: "1" }), /Unsupported/);
  });
});

// ---------------------------------------------------------------------------
describe("GHA-04 — Firebase CLI child environment", () => {
  const parent = {
    PATH: "/bin", GOOGLE_APPLICATION_CREDENTIALS: "/tmp/wif.json",
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: "secret", ACTIONS_ID_TOKEN_REQUEST_URL: "https://x",
    GITHUB_TOKEN: "ghs_x", FIREBASE_TOKEN: "1//x", GOOGLE_OAUTH_ACCESS_TOKEN: "ya29.x",
    HOME: "/home/runner", USERPROFILE: "C:\\Users\\me", XDG_CONFIG_HOME: "/home/runner/.config",
    PHARMAPP_DEPLOY_SHA: "a".repeat(40),
  };

  test("only allow-listed keys pass; home directories are replaced by the isolated one", () => {
    const env = firebaseChildEnv(parent, "/tmp/iso");
    assert.deepEqual(Object.keys(env).sort(), ["CI", "GOOGLE_APPLICATION_CREDENTIALS", "HOME", "PATH", "USERPROFILE", "XDG_CONFIG_HOME"]);
    assert.equal(env.HOME, "/tmp/iso");
    assert.equal(env.USERPROFILE, "/tmp/iso");
    assert.equal(env.XDG_CONFIG_HOME, "/tmp/iso");
    for (const k of ["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL", "GITHUB_TOKEN", "FIREBASE_TOKEN", "GOOGLE_OAUTH_ACCESS_TOKEN"]) {
      assert.equal(Object.hasOwn(env, k), false, k);
    }
  });

  test("the allowlist names no credential-bearing variable other than the WIF file path", () => {
    for (const k of FIREBASE_CHILD_ENV_ALLOWLIST) {
      assert.doesNotMatch(k, /TOKEN|SECRET|PASSWORD|^HOME$|USERPROFILE|XDG/, k);
    }
  });

  test("an isolated config home is mandatory", () => {
    assert.throws(() => firebaseChildEnv(parent, ""), TypeError);
    assert.throws(() => firebaseChildEnv(parent, undefined), TypeError);
  });
});
