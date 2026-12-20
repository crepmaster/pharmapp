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
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

/**
 * POSIX basic regex → JS regex source. In a BRE, `\( \) \{ \}` group and
 * count while bare `( ) { } + ? |` are literal: the reverse of JS.
 */
function breToJs(bre) {
  let out = "";
  for (let i = 0; i < bre.length; i++) {
    const c = bre[i];
    if (c === "\\" && i + 1 < bre.length) {
      const n = bre[++i];
      out += "(){}".includes(n) ? n : `\\${n}`;
    } else {
      out += "(){}+?|".includes(c) ? `\\${c}` : c;
    }
  }
  return out;
}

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
    // Step-4 lot H1: the only staging deletion allowed is the retired
    // createAdminUser endpoint. Prod stays empty (REQ-3-DEL-03, REQ-4-DEL-01).
    assert.deepEqual(staging.allowedDeletions, ["createAdminUser"]);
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

  test("phases are a subset of ALL_PHASES; the workflow ref is pinned to main", () => {
    for (const p of [staging, prod]) for (const ph of p.phases) assert.ok(ALL_PHASES.includes(ph));
    assert.equal(DEPLOY_WORKFLOW_REF, "crepmaster/pharmapp/.github/workflows/deploy.yml@refs/heads/main");
  });

  // REQ-3-PROMO-07: the gate job reads the floor with the `sed -n` of its
  // "Deployer floor" step. The pattern is taken from deploy.yml itself, so a
  // change to the sed or to the source line that empties the floor (and
  // makes the gate refuse every deployment) fails here.
  test("the gate's own sed, applied to this file, yields MIN_DEPLOYER_SHA", () => {
    assert.match(MIN_DEPLOYER_SHA, /^[0-9a-f]{40}$/);
    const wf = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
    const seds = [...wf.matchAll(/min=\$\(sed -n '([^']*)' scripts\/deployProfiles\.mjs\)/g)];
    assert.equal(seds.length, 1, "exactly one floor sed reading scripts/deployProfiles.mjs");
    const m = /^s\/(.*)\/\\1\/p$/.exec(seds[0][1]);
    assert.ok(m, `floor sed is not of the form s/<re>/\\1/p: ${seds[0][1]}`);
    const re = new RegExp(breToJs(m[1]));
    const src = readFileSync(new URL("./deployProfiles.mjs", import.meta.url), "utf8");
    // The repo stores LF (.gitattributes eol=lf); a Windows work tree has CRLF.
    const hits = src.split(/\r?\n/).map((l) => re.exec(l)).filter(Boolean);
    assert.equal(hits.length, 1, "exactly one line matched by the floor sed");
    assert.equal(hits[0][1], MIN_DEPLOYER_SHA);
  });

  test("breToJs translates the POSIX basic-regex forms the floor sed may use", () => {
    assert.equal(breToJs(String.raw`^a\(b\)c\{2\}$`), "^a(b)c{2}$");
    assert.equal(breToJs("a(b){c}+?|"), String.raw`a\(b\)\{c\}\+\?\|`);
    assert.ok(!new RegExp(breToJs(String.raw`x\([0-9a-f]\{40\}\)`)).test("x" + "A".repeat(40)));
  });

  // MIN_DEPLOYER_SHA must name a commit on main's first-parent line: a state
  // main actually reached, like the SHAs the gate accepts. A floor unknown to
  // the repository makes the gate refuse everything with a misleading
  // "predates the floor". Needs the full history: skipped on a shallow
  // checkout or without git (CI checks out shallow, so only a local run
  // sees this).
  test("MIN_DEPLOYER_SHA is a first-parent commit of HEAD (full history only)", (t) => {
    const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    try {
      if (git("rev-parse", "--is-shallow-repository") !== "false") return t.skip("shallow checkout");
    } catch {
      return t.skip("git unavailable");
    }
    git("cat-file", "-e", `${MIN_DEPLOYER_SHA}^{commit}`);
    assert.ok(git("rev-list", "--first-parent", "HEAD").split("\n").includes(MIN_DEPLOYER_SHA));
  });

  // REQ-3-PROMO-07: "raise it after every fix to a deployment guard". Each
  // fix below must be contained in the floor, so that no SHA whose history
  // lacks it can be deployed. Append a commit here when a guard is fixed,
  // then raise the floor. Needs the full history, like the test above.
  // Limits: the floor only looks at ancestry, so a revert of a fix made on
  // top of the floor still deploys (REQ-3-RB-01 needs reverts to deploy).
  // And this list is kept by hand: it catches a floor lowered below a listed
  // fix and a mistyped SHA, not a guard fix nobody listed.
  const GUARD_FIXES = [
    ["bcb5e7da356b09e12a2b4e933582c0a66c4c8dc7", "step-3 deployer L1-L9 (PR #11)"],
    ["81621720753e09af3a123d6e822828e25ce0dce7", "deploy-surface guard enforces the L9 exemption by text (PR #16)"],
    ["821742fe25efb96077188a5203cfd66a01dee2fa", "recette refuses before any business write, REQ-3-RECETTE-04 (PR #18)"],
    ["2af034011b6c8b7cb91f49ae6bac3bb5554d5856", "createAdminUser retired, staging allowedDeletions, lot H1 (PR #22)"],
    ["5a04ac9661a280f92654d96cec3ed094fe97e551", "rest of lot H1, tests and docs only: listed so the floor holds the whole lot (PR #22)"],
  ];
  test("MIN_DEPLOYER_SHA contains every deployment-guard fix (full history only)", (t) => {
    const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    try {
      if (git("rev-parse", "--is-shallow-repository") !== "false") return t.skip("shallow checkout");
    } catch {
      return t.skip("git unavailable");
    }
    const contains = (ancestor) => {
      try { git("merge-base", "--is-ancestor", ancestor, MIN_DEPLOYER_SHA); return true; } catch { return false; }
    };
    assert.ok(GUARD_FIXES.length > 0, "an empty list would check nothing");
    const missing = GUARD_FIXES.filter(([sha]) => !contains(sha)).map(([sha, why]) => `${sha.slice(0, 8)} (${why})`);
    assert.deepEqual(missing, [], "the floor predates these guard fixes");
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
    // The deploy stage, the one with an identity, keeps all three conditions.
    for (const [env, code] of cases) {
      assert.equal(checkRunContext({ phase: "expand", profile: staging, env, stage: "deploy" }).code, code, `deploy stage: ${code}`);
    }
  });

  test("v3.3 exception: the build stage of any phase needs GITHUB_ACTIONS=true only (REQ-3-CI-01)", () => {
    const ciYml = { GITHUB_ACTIONS: "true", GITHUB_WORKFLOW_REF: "crepmaster/pharmapp/.github/workflows/ci.yml@refs/pull/17/merge" };
    for (const p of [staging, prod]) {
      for (const phase of p.phases.filter((ph) => ph !== "preflight")) {
        const verdict = checkRunContext({ phase, profile: p, env: ciYml, stage: "build" });
        assert.equal(verdict.ok, true, `${p.name} ${phase}`);
        assert.equal(verdict.ci, true, `${p.name} ${phase}: the build stage must run as CI (checkout check, stage required)`);
      }
    }
    assert.equal(checkRunContext({ phase: "expand", profile: staging, env: { GITHUB_ACTIONS: "true" }, stage: "build" }).ok, true);
  });

  test("v3.3 exception: never outside Actions, and only for the exact stage 'build'", () => {
    for (const env of [{}, { GITHUB_ACTIONS: "1" }, { GITHUB_ACTIONS: "TRUE" }, { GITHUB_WORKFLOW_REF: DEPLOY_WORKFLOW_REF, PHARMAPP_DEPLOY_ENVIRONMENT: "staging" }]) {
      assert.equal(checkRunContext({ phase: "expand", profile: staging, env, stage: "build" }).code, "NOT_IN_CI", JSON.stringify(env));
    }
    const ciYml = { GITHUB_ACTIONS: "true", GITHUB_WORKFLOW_REF: "crepmaster/pharmapp/.github/workflows/ci.yml@refs/heads/main" };
    for (const stage of ["deploy", null, undefined, "Build", "build ", "build,deploy"]) {
      assert.equal(checkRunContext({ phase: "expand", profile: staging, env: ciYml, stage }).code, "WRONG_WORKFLOW", String(stage));
    }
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

// ---------------------------------------------------------------------------
// L3 — build/deploy stage verdicts (REQ-3-GHA-03/04)
// ---------------------------------------------------------------------------
import { createHash as l3Hash } from "node:crypto";
import {
  checkStage, checkStageIdentity, checkBuildManifest, webDefinesFingerprint, BUILD_MANIFEST_SCHEMA,
} from "./deployChecks.mjs";

describe("L3 — stage verdicts", () => {
  const hex = (t) => l3Hash("sha256").update(t, "utf8").digest("hex");
  const H = "sha256:" + "a".repeat(64);
  const staging = PROFILES.staging;
  const good = (over = {}) => ({
    schema: BUILD_MANIFEST_SCHEMA, project: "mediexchange-staging", profile: "staging", phase: "expand",
    sha: "d".repeat(40), functions: { hash: H, fileCount: 3 },
    hosting: { admin: { artifactHash: H, indexHash: "b".repeat(64), definesFingerprint: "fa" },
      app: { artifactHash: H, indexHash: "b".repeat(64), definesFingerprint: "fb" } },
    ...over,
  });
  const fp = { admin: "fa", app: "fb" };
  const check = (manifest, webFingerprints = fp) =>
    checkBuildManifest({ manifest, profile: staging, phase: "expand", sha: "d".repeat(40), webFingerprints });

  test("defines fingerprint ignores key order and changes with any value", () => {
    const a = webDefinesFingerprint({ B: "2", A: "1" }, hex);
    assert.equal(a, webDefinesFingerprint({ A: "1", B: "2" }, hex));
    assert.notEqual(a, webDefinesFingerprint({ A: "1", B: "3" }, hex));
    assert.notEqual(a, webDefinesFingerprint({ A: "1", B: "2", C: "" }, hex));
  });

  test("the matching manifest is accepted", () => assert.equal(check(good()).ok, true));

  for (const [label, over] of [
    ["another schema", { schema: 2 }],
    ["another project", { project: "mediexchange" }],
    ["another profile", { profile: "prod" }],
    ["another phase", { phase: "verify" }],
    ["another SHA", { sha: "e".repeat(40) }],
    ["a malformed Functions hash", { functions: { hash: "sha256:xyz" } }],
    ["no hosting for expand", { hosting: null }],
    ["one site missing", { hosting: { admin: good().hosting.admin } }],
    ["a malformed site index hash", { hosting: { ...good().hosting, app: { ...good().hosting.app, indexHash: "zz" } } }],
  ]) {
    test(`${label} → BUILD_MANIFEST_MISMATCH`, () => assert.equal(check(good(over)).code, "BUILD_MANIFEST_MISMATCH"));
  }

  test("other defines → BUILD_MANIFEST_MISMATCH naming the site", () => {
    const r = check(good(), { admin: "fa", app: "other" });
    assert.equal(r.code, "BUILD_MANIFEST_MISMATCH");
    assert.match(r.message, /hosting app defines/);
  });

  test("absent manifest → BUILD_MANIFEST_MISSING", () => assert.equal(check(null).code, "BUILD_MANIFEST_MISSING"));

  test("stage resolution", () => {
    assert.deepEqual([checkStage({ stage: undefined, ci: false }).stage], [null]);
    assert.equal(checkStage({ stage: undefined, ci: true }).code, "STAGE_REQUIRED");
    assert.equal(checkStage({ stage: "deploy", ci: false }).code, "DEPLOY_STAGE_NOT_IN_CI");
    assert.equal(checkStage({ stage: "Build", ci: true }).code, "STAGE_UNKNOWN");
    assert.equal(checkStage({ stage: "build", ci: false }).stage, "build");
  });

  test("identity per stage: build holds none, deploy holds no OIDC request variable", () => {
    assert.equal(checkStageIdentity({ stage: "build", env: {} }).ok, true);
    assert.equal(checkStageIdentity({ stage: "build", env: { GOOGLE_APPLICATION_CREDENTIALS: "" } }).code, "BUILD_HAS_IDENTITY");
    assert.equal(checkStageIdentity({ stage: "deploy", env: { GOOGLE_APPLICATION_CREDENTIALS: "/x" } }).ok, true);
    assert.equal(checkStageIdentity({ stage: "deploy", env: { ACTIONS_ID_TOKEN_REQUEST_URL: "" } }).code, "DEPLOY_ENV_NOT_SCRUBBED");
    // A local preflight is not judged on its environment (unchanged behaviour).
    assert.equal(checkStageIdentity({ stage: null, env: { ACTIONS_ID_TOKEN_REQUEST_TOKEN: "x" } }).ok, true);
  });
});

import { checkPromotionImplemented } from "./deployChecks.mjs";
import fsL3 from "node:fs";

describe("L3 — prod expand stays refused until the promotion checks exist (review L3, MINEUR F)", () => {
  test("prod expand is refused even with remote phases opened", () => {
    const opened = { ...PROFILES.prod, remotePhasesEnabled: true };
    assert.equal(checkPromotionImplemented({ phase: "expand", profile: opened }).code, "PROMOTION_CHECK_NOT_IMPLEMENTED");
  });
  test("it does not block what is allowed today", () => {
    assert.equal(checkPromotionImplemented({ phase: "expand", profile: PROFILES.staging }).ok, true);
    assert.equal(checkPromotionImplemented({ phase: "preflight", profile: PROFILES.prod }).ok, true);
  });
  test("prod requires promotion, staging does not", () => {
    assert.equal(PROFILES.prod.promotionRequired, true);
    assert.equal(PROFILES.staging.promotionRequired, false);
  });
  test("runDeploy applies it before the lock and any installation", () => {
    const src = fsL3.readFileSync(new URL("./deploy.mjs", import.meta.url), "utf8");
    const call = src.indexOf("must(checkPromotionImplemented({ phase, profile }));");
    assert.ok(call > 0, "runDeploy does not call checkPromotionImplemented");
    assert.ok(call < src.indexOf("deps.lock.acquire("), "checked after the lock");
  });
});
