/**
 * deploy — the single supported entry point for deploying a Firebase project.
 *
 *   npm run deploy -- <phase> --project=<id>
 *   npm run deploy -- --release-lock [--confirm-uuid=<uuid>]
 *
 * Step-3 contract (docs/release/CONTRACT_STEP3_DEPLOY_GHA.md), lots L1-L2:
 * replaces `deploy-staging.mjs`. Every project-specific value comes from a
 * versioned profile (`deployProfiles.mjs`), and the orchestration is the
 * function `runDeploy({ argv, deps })`: the CLI runner, Firestore, the remote
 * client, git, the clock and the file system are injected, so every refusal
 * can be tested with spies (proof P1) without a project or credentials.
 *
 * Why an entry point and not just the Firebase hook
 * -------------------------------------------------
 * `firebase.json`'s `predeploy` only runs when someone goes through the
 * Firebase CLI's deploy command. A direct `gcloud`, a partial command or a
 * different CI runner bypasses it entirely. The hook is a safety net for one
 * path; this script is the path.
 *
 * Phases, not one button
 * ----------------------
 * Firebase does not switch Functions, Rules and Hosting atomically, so a
 * single "deploy everything" is a lie. The operator states compatibility:
 *
 *   preflight  no mutation — builds, verifies and tests locally
 *   expand     additive: Functions, verify online, Hosting
 *   recette    staging only: repair, reseed, sale + exchange, receipt (L5)
 *   contract   restrictive: Rules only, once a matching expand AND recette are PROVEN
 *   verify     post-deployment checks, no mutation
 *
 * Outside `preflight`, a phase runs only from deploy.yml on main, in the
 * GitHub environment matching the profile (REQ-3-RUN-01) — a guard against
 * mistakes; the security boundary is WIF + D6.
 *
 * Verdicts live in `deployChecks.mjs`, subprocess handling in
 * `deployRunner.mjs`, mutual exclusion in `deployLock.mjs`.
 */

import fs from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  checkPhase,
  checkProject,
  checkRunContext,
  checkStage,
  checkStageIdentity,
  checkPromotionImplemented,
  checkBuildManifest,
  webDefinesFingerprint,
  BUILD_MANIFEST_SCHEMA,
  checkRemotePhaseEnabled,
  checkWorktreeClean,
  checkCommitPushed,
  checkCiCheckout,
  checkNoCiDrift,
  checkFunctionsIgnore,
  checkPredeployHook,
  checkContractPrerequisite,
  checkRemoteFunctions,
  checkDeletionPlan,
  checkMigrationSafety,
  checkWebSdkConfig,
  checkWebDefines,
  checkHostingTargets,
  checkFunctionsEnv,
  checkContractRecord,
  checkDemoRecette,
  checkNoConcurrentRun,
  checkRequiredTools,
  checkFirebaseRuntime,
  checkFirebaseCliVersion,
  checkNoGitDrift,
  concludeRelease,
  combineFailureWithRelease,
  checkHeadAttached,
  checkOriginConfigured,
  checkFunctionsSource,
  checkFunctionsMain,
  parseJsonOrRefuse,
  buildManifest,
  redactSecrets,
  recettePasswords,
} from "./deployChecks.mjs";
import { acquireLock, readLock, releaseOwnLock, releaseLockManually } from "./deployLock.mjs";
import {
  runCommand,
  runNpm,
  runFirebase,
  probeTool,
  resolveNpmRuntime,
  resolveFirebaseCli,
  firebaseChildEnv,
} from "./deployRunner.mjs";
import { hashFunctionsArtifact, functionsIgnoreGlobs, SYMLINK_CYCLE_CODE } from "./deployArtifact.mjs";
import { exportedNames } from "../functions/scripts/verifyExports.mjs";
import {
  remoteClient,
  inspectFunctionSet,
  compareFunctionRevisions,
  inspectHosting,
  inspectRules,
} from "./deployRemoteProof.mjs";
import { runRecette, applyReseedInTx } from "./deployRecette.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A controlled refusal. Carries the verdict; never a crash. */
export class DeployRefusal extends Error {
  constructor(verdict) {
    super(verdict.message);
    this.name = "DeployRefusal";
    this.code = verdict.code;
    this.verdict = verdict;
  }
}

/** Firebase CLI subcommands that mutate a project (P1: must never follow a refusal). */
export const MUTATING_FIREBASE_COMMANDS = Object.freeze(["deploy", "functions:delete"]);

/**
 * Runs one phase, or one stage of it. Resolves with `{ ok: true, phase,
 * project, stage }`, or rejects with a DeployRefusal after releasing the lock
 * this run owns. Any other exception is a crash: the lock is deliberately kept
 * for a human.
 *
 * Stages (REQ-3-GHA-03/04): in deploy.yml a phase runs as two jobs.
 *   --stage=build   no identity. Installs WITH scripts, runs every test, builds
 *                   Functions and (expand) both web sites, hashes them, writes
 *                   `.deploy/build/manifest.json`. Calls no remote service.
 *   --stage=deploy  the only identity-bearing stage. Installs with
 *                   --ignore-scripts, runs nothing of the test suites, holds the
 *                   downloaded artefact to the manifest, then talks to the
 *                   project. npm and the Firebase CLI get an allowlisted
 *                   environment with an empty HOME.
 * Locally (no --stage), `preflight` runs as one piece, without identity and
 * without remote access: the build stage plus a local manifest.
 */
export async function runDeploy({ argv, deps }) {
  const { root, stateDir, env, say } = deps;
  let ownedLockUuid = null;

  const fail = (verdict) => {
    throw new DeployRefusal(verdict);
  };
  const must = (verdict) => (verdict.ok ? verdict : fail(verdict));

  const readText = (rel) => deps.fs.readText(path.join(root, rel));

  async function git(args, { tolerant = false } = {}) {
    const r = await deps.git(args);
    if (r.ok) return r.stdout;
    if (tolerant) return null;
    return fail({ code: "GIT_FAILED", message: r.message });
  }

  try {
    // ---- arguments and profile ------------------------------------------
    const phases = argv.filter((a) => !a.startsWith("-"));
    const projects = argv.filter((a) => a.startsWith("--project="));
    const stages = argv.filter((a) => a.startsWith("--stage="));
    if (phases.length > 1 || projects.length > 1 || stages.length > 1) {
      fail({ code: "ARGS_AMBIGUOUS", message: "Give exactly one phase, one --project=<id> and at most one --stage=<stage>." });
    }
    const phase = phases[0];
    // Everything after the first "=": `--project=a=b` is project "a=b"
    // (unknown, refused), never "a" (architect review remark).
    const project = projects[0]?.slice("--project=".length);
    const stageArg = stages[0]?.slice("--stage=".length);
    const { profile } = must(checkProject(project));
    must(checkPhase(phase, profile));
    const { ci } = must(checkRunContext({ phase, profile, env, stage: stageArg }));
    const { stage } = must(checkStage({ stage: stageArg, ci }));
    must(checkStageIdentity({ stage, env }));
    must(checkRemotePhaseEnabled({ phase, profile }));
    must(checkPromotionImplemented({ phase, profile }));

    say(`\n▸ deploy — phase '${phase}'${stage ? `, stage '${stage}'` : ""} on ${profile.projectId} (profile ${profile.name})\n`);

    must(checkNoConcurrentRun(deps.lock.read(), deps.now()));

    // npm's own JavaScript, handed to us by npm. Its absence means this script
    // was launched directly rather than through `npm run deploy`.
    const { npmCli } = must(deps.npmRuntime());
    const tools = deps.bootstrapTools(npmCli);
    must(checkRequiredTools(phase, tools, stage));
    say("  ✓ bootstrap tools present");

    must(checkWorktreeClean(await git(["status", "--porcelain", "--untracked-files=all"])));
    say("  ✓ worktree clean");

    const localSha = await git(["rev-parse", "HEAD"]);
    let branch = null;
    let remoteSha = null;
    if (ci) {
      // deploy.yml checks out the dispatched SHA (detached HEAD).
      must(checkCiCheckout({ headSha: localSha, expectedSha: env.PHARMAPP_DEPLOY_SHA }));
      say(`  ✓ checkout is the dispatched ${localSha.slice(0, 8)}`);
    } else {
      branch = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
      must(checkHeadAttached(branch));
      must(checkOriginConfigured(await git(["remote"], { tolerant: true })));
      // The remote SHA comes from the SERVER, not from a cached ref.
      const lsRemote = await git(["ls-remote", "origin", `refs/heads/${branch}`], { tolerant: true });
      remoteSha = lsRemote ? lsRemote.split(/\s+/)[0] : null;
      must(checkCommitPushed({ localSha, remoteSha, branch, source: "ls-remote" }));
      say(`  ✓ ${branch} @ ${localSha.slice(0, 8)} confirmed on the server`);
    }

    const firebaseConfig = must(parseJsonOrRefuse(readText("firebase.json"), "firebase.json")).value;
    must(checkFunctionsSource(firebaseConfig));
    must(checkFunctionsIgnore(firebaseConfig));
    must(checkPredeployHook(firebaseConfig));
    const firebaseRc = must(parseJsonOrRefuse(readText(".firebaserc"), ".firebaserc")).value;
    must(checkHostingTargets(firebaseRc, firebaseConfig, profile));
    // REQ-3-PROD-01 / L6: every env file firebase-tools loads for this project.
    must(checkFunctionsEnv({
      files: Object.fromEntries(profile.functionsEnvFiles.map((name) => [name, readText(path.join("functions", name))])),
      profile,
    }));
    say("  ✓ firebase.json, Hosting targets and Functions env match the profile");

    const functionsPkg = must(parseJsonOrRefuse(readText("functions/package.json"), "functions/package.json")).value;
    must(checkFunctionsMain(functionsPkg));
    say("  ✓ package main points at the verified entry point");

    if ((phase !== "preflight" || stage === "deploy") && env.FIRESTORE_EMULATOR_HOST) {
      fail({ code: "EMULATOR_FORBIDDEN", message: "Remote phases refuse FIRESTORE_EMULATOR_HOST." });
    }

    // The web configuration is read BEFORE any installation or mutation, so a
    // missing repository variable (D12) refuses early. Both stages read it:
    // build to pass it to Flutter, deploy to check it against the project and
    // against what the build job says it used.
    let webSites = null;
    if (phase === "expand") {
      webSites = profile.hosting.map((site) => {
        const prefix = profile.webConfigEnvPrefix[site.name];
        const [apiKey, appId, senderId] = ["API_KEY", "APP_ID", "SENDER_ID"].map((k) => env[`${prefix}_${k}`]);
        if ([apiKey, appId, senderId].some((v) => typeof v !== "string" || v.trim() === "")) {
          fail({ code: "WEB_CONFIG_MISSING", message: `${prefix}_API_KEY, _APP_ID and _SENDER_ID must be set (repository variables, D12).` });
        }
        if (!/^1:\d+:web:[a-fA-F0-9]+$/.test(appId) || !/^\d+$/.test(senderId) || appId.split(":")[1] !== senderId) {
          fail({ code: "WEB_CONFIG_INVALID", message: `${prefix} App ID and sender ID do not agree.` });
        }
        const defines = {
          PHARMAPP_FIREBASE_PROJECT_ID: profile.projectId,
          PHARMAPP_FIREBASE_API_KEY: apiKey,
          PHARMAPP_FIREBASE_APP_ID: appId,
          PHARMAPP_FIREBASE_SENDER_ID: senderId,
          ...profile.webBehaviourDefines,
        };
        // REQ-3-PROD-02, before any mutation.
        must(checkWebDefines({ defines, profile }));
        return { ...site, apiKey, appId, senderId, defines, definesFingerprint: webDefinesFingerprint(defines, deps.hash.text) };
      });
      say("  ✓ web build defines match the profile");
    }

    // REQ-3-GHA-04: the deploy stage runs only on the build job's output, and
    // only if the manifest names this very run. Read before the lock and
    // before any installation.
    const buildManifestPath = path.join(stateDir, "build", "manifest.json");
    let built = null;
    if (stage === "deploy") {
      const text = deps.fs.readText(buildManifestPath);
      const manifest = text === null ? null : must(parseJsonOrRefuse(text, ".deploy/build/manifest.json")).value;
      built = must(checkBuildManifest({
        manifest, profile, phase, sha: localSha,
        webFingerprints: webSites ? Object.fromEntries(webSites.map((s) => [s.name, s.definesFingerprint])) : null,
      })).manifest;
      say("  ✓ build manifest names this project, phase and SHA");
    }

    const acquired = must(deps.lock.acquire({
      phase,
      pid: deps.pid,
      hostname: deps.hostname,
      gitSha: localSha,
      nowMs: deps.now(),
    }));
    ownedLockUuid = acquired.uuid;

    // --- anti-drift check ------------------------------------------------------
    async function driftVerdict() {
      const finalStatus = await git(["status", "--porcelain", "--untracked-files=all"]);
      const finalSha = await git(["rev-parse", "HEAD"]);
      if (ci) return checkNoCiDrift({ initialSha: localSha, finalStatus, finalSha });
      const finalBranch = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
      const finalLsRemote = await git(["ls-remote", "origin", `refs/heads/${branch}`], { tolerant: true });
      return checkNoGitDrift({
        initialSha: localSha,
        initialBranch: branch,
        initialRemoteSha: remoteSha,
        finalStatus,
        finalSha,
        finalBranch,
        finalRemoteSha: finalLsRemote ? finalLsRemote.split(/\s+/)[0] : null,
        finalRemoteSource: "ls-remote",
      });
    }

    function hashFunctionsPayload() {
      try {
        return deps.hash.functions(firebaseConfig);
      } catch (e) {
        if (e && e.code === SYMLINK_CYCLE_CODE) fail({ code: e.code, message: e.message });
        throw e;
      }
    }

    if (stage !== "deploy") {
      // =====================================================================
      // BUILD (CI build job, or the whole of a local preflight). No identity,
      // no Firebase CLI call outside the local emulator, no remote read.
      // =====================================================================
      say("\n  local gates (no mutation, nothing leaves this machine)");

      async function gate(label, npmArgs, timeoutMs) {
        const r = await deps.runNpm(npmCli, npmArgs, { timeoutMs });
        say(`  ${r.ok ? "✓" : "✗"} ${label}`);
        if (!r.ok) fail({ code: r.code, message: `${label}: ${r.message}` });
        return r;
      }

      // Dependencies come from the lockfiles: `npm ci` reinstalls exactly what
      // is pinned. The two trees install separately and deliberately.
      await gate("install functions (npm ci)", ["ci", "--prefix", "functions"], 900_000);
      await gate("install tooling (npm ci)", ["ci", "--prefix", "tools/deploy"], 900_000);

      // The Firebase CLI exists only once tools/deploy is installed; it is
      // resolved from tools/deploy's lockfile, never from functions.
      const firebase = deps.resolveFirebaseCli();
      must(checkFirebaseRuntime(phase, firebase));
      say(`  ✓ Firebase CLI ${firebase.version} resolved from tools/deploy's lockfile`);

      const toolsPkg = must(parseJsonOrRefuse(readText("tools/deploy/package.json"), "tools/deploy/package.json")).value;
      const toolsLock = must(parseJsonOrRefuse(readText("tools/deploy/package-lock.json"), "tools/deploy/package-lock.json")).value;
      must(checkFirebaseCliVersion({
        declaredVersion: toolsPkg?.devDependencies?.["firebase-tools"],
        lockedVersion: toolsLock?.packages?.["node_modules/firebase-tools"]?.version,
        installedVersion: firebase.version,
      }));
      say("  ✓ CLI version agrees across manifest, lockfile and installation");

      await gate("functions build", ["--prefix", "functions", "run", "build"], 600_000);
      await gate("artefact verification", ["--prefix", "functions", "run", "verify:exports"], 60_000);
      await gate("functions test suite", ["--prefix", "functions", "test"], 900_000);
      await gate("barrier self-test", ["--prefix", "functions", "run", "test:barrier"], 120_000);
      await gate("deploy gate self-test", ["run", "test:deploy"], 300_000);
      await gate("firestore rules suite", ["--prefix", "functions", "run", "test:rules"], 900_000);

      // Web builds (expand). The registered SDK config of the target project
      // (apps:sdkconfig) needs an identity: it is checked by the deploy stage,
      // before any mutation (architect review L8 D1).
      let hosting = null;
      if (phase === "expand") {
        const runtime = deps.flutter.runtime();
        if (!runtime) fail({ code: "FLUTTER_RUNTIME_MISSING", message: "Set FLUTTER_ROOT to an installed Flutter SDK with its cached Dart tool." });
        hosting = [];
        for (const site of webSites) {
          for (const assets of site.name === "app" ? ["assets/images", "assets/icons"] : ["assets/images"]) {
            if (!deps.fs.exists(path.join(root, site.dir, assets))) {
              fail({ code: "WEB_ASSET_MISSING", message: `${site.dir}/${assets} is required by pubspec.yaml.` });
            }
          }
          const cwd = path.join(root, site.dir);
          const pub = await deps.flutter.run(runtime, ["pub", "get"], { cwd, timeoutMs: 900_000 });
          if (!pub.ok) fail({ code: pub.code, message: `${site.name} pub get: ${pub.message}` });
          const build = await deps.flutter.run(runtime, ["build", "web", "--release",
            ...Object.entries(site.defines).map(([k, v]) => `--dart-define=${k}=${v}`),
          ], { cwd, timeoutMs: 1_200_000 });
          if (!build.ok) fail({ code: build.code, message: `${site.name} web build: ${build.message}` });
          const outDir = path.join(cwd, "build", "web");
          const index = path.join(outDir, "index.html");
          if (!deps.fs.exists(index)) fail({ code: "WEB_BUILD_EMPTY", message: `${site.name} build produced no index.html.` });
          // L8b: what the script passed. The app exposes what it actually uses.
          deps.fs.writeText(path.join(outDir, "build-info.json"),
            JSON.stringify({ project: profile.projectId, sha: localSha, profile: profile.name }) + "\n");
          hosting.push({ ...site, outDir, artifactHash: deps.hash.directory(outDir), indexHash: deps.hash.file(index) });
          say(`  ✓ ${site.name} web build hashed`);
        }
      }

      // --- artefact identity ---------------------------------------------------
      // Computed AFTER the last build and every test, over exactly the file set
      // Firebase would package: the lib compiled from this commit, by the run
      // whose gates just passed. (The gates exercise the sources; this hash
      // binds the compiled output, which the deploy stage recompiles and
      // must reproduce.)
      const artefact = hashFunctionsPayload();
      say(`  ✓ Functions payload hashed — ${artefact.fileCount} files, ${artefact.hash.slice(0, 22)}…`);

      const { sha: finalSha } = must(await driftVerdict());
      say("  ✓ no Git drift since the start");

      if (stage === "build") {
        // What the deploy job will hold the artefact to. Hashes and the defines
        // FINGERPRINT only: the artefact carries no secret (public repository).
        const stageManifest = {
          schema: BUILD_MANIFEST_SCHEMA,
          project: profile.projectId,
          profile: profile.name,
          phase,
          sha: finalSha,
          functions: { hash: artefact.hash, fileCount: artefact.fileCount },
          hosting: hosting ? Object.fromEntries(hosting.map((site) => [site.name, {
            artifactHash: site.artifactHash, indexHash: site.indexHash, definesFingerprint: site.definesFingerprint,
          }])) : null,
          builtAt: new Date(deps.now()).toISOString(),
        };
        deps.fs.writeText(buildManifestPath, JSON.stringify(stageManifest, null, 2) + "\n");
        const release = deps.lock.release(ownedLockUuid);
        ownedLockUuid = null;
        must(concludeRelease(release));
        say(`\n✅ build stage of ${phase} passed — ${localSha.slice(0, 8)} for ${profile.projectId}. No identity was used.\n`);
        return { ok: true, phase, project: profile.projectId, stage: "build", buildManifest: buildManifestPath };
      }

      // Local preflight. Written ONLY now: neither the hash nor the drift check
      // has refused.
      const manifest = buildManifest({
        projectId: profile.projectId,
        phase: "preflight",
        gitSha: finalSha,
        branch,
        functionsArtifactHash: artefact.hash,
        functionsVerified: true,
        hostingArtifactHash: null,
        hostingVerified: false,
        toolVersions: { ...tools, firebase: firebase.ok ? firebase.version : null },
        timestamp: new Date(deps.now()).toISOString(),
      });
      const out = path.join(stateDir, `manifest-preflight-${profile.name}-${localSha.slice(0, 8)}.json`);
      deps.fs.writeText(out, JSON.stringify(manifest, null, 2) + "\n");
      const release = deps.lock.release(ownedLockUuid);
      ownedLockUuid = null;
      must(concludeRelease(release));
      say(`\n✅ preflight passed — ${localSha.slice(0, 8)} is deployable to ${profile.projectId}.`);
      say(`   Manifest (local cache, NOT proof): ${path.relative(root, out)}`);
      say("   No mutation was performed.\n");
      return { ok: true, phase, project: profile.projectId, manifest: out };
    }

    // =======================================================================
    // DEPLOY STAGE (CI deploy job, identity from WIF). Runs no test suite.
    // functions/lib is NOT taken from the build job: it is recompiled here,
    // from this checkout, BEFORE any of it is loaded, and held to the
    // manifest. The build job ran install scripts, jest, the emulator and pub;
    // nothing it produced is executed in this job (architect review L3,
    // MAJEUR A). build/web is served, never executed here (REQ-3-GHA-05).
    // =======================================================================
    say("\n  deploy stage — artefact from the build job, identity from WIF");

    // REQ-3-GHA-04: npm (no ~/.npmrc, no inherited token), the Firebase CLI
    // and the hooks it runs get the allowlisted environment and an empty HOME.
    // git and the bootstrap probes keep the job environment, already scrubbed
    // of the OIDC request variables (checkStageIdentity).
    const childEnv = deps.isolatedEnv();

    async function install(label, npmArgs) {
      const r = await deps.runNpm(npmCli, npmArgs, { timeoutMs: 900_000, env: childEnv });
      say(`  ${r.ok ? "✓" : "✗"} ${label}`);
      if (!r.ok) fail({ code: r.code, message: `${label}: ${r.message}` });
    }
    // No dependency lifecycle script runs in the job that holds the identity.
    await install("install functions (npm ci --ignore-scripts)", ["ci", "--ignore-scripts", "--prefix", "functions"]);
    await install("install tooling (npm ci --ignore-scripts)", ["ci", "--ignore-scripts", "--prefix", "tools/deploy"]);

    const firebase = deps.resolveFirebaseCli();
    must(checkFirebaseRuntime(phase, firebase));
    const toolsPkgDeploy = must(parseJsonOrRefuse(readText("tools/deploy/package.json"), "tools/deploy/package.json")).value;
    const toolsLockDeploy = must(parseJsonOrRefuse(readText("tools/deploy/package-lock.json"), "tools/deploy/package-lock.json")).value;
    must(checkFirebaseCliVersion({
      declaredVersion: toolsPkgDeploy?.devDependencies?.["firebase-tools"],
      lockedVersion: toolsLockDeploy?.packages?.["node_modules/firebase-tools"]?.version,
      installedVersion: firebase.version,
    }));
    say(`  ✓ Firebase CLI ${firebase.version} from tools/deploy's lockfile`);

    // Same command as the predeploy hook (prebuild cleans lib first), same
    // isolated environment. Its output must equal what the build job tested.
    await install("functions build from this checkout", ["--prefix", "functions", "run", "build"]);
    const artefact = hashFunctionsPayload();
    if (artefact.hash !== built.functions.hash) {
      fail({ code: "ARTIFACT_MISMATCH", message: "functions/lib compiled here differs from the one the build job tested." });
    }
    say(`  ✓ Functions payload, compiled here, matches the build manifest — ${artefact.hash.slice(0, 22)}…`);

    let hosting = null;
    if (phase === "expand") {
      hosting = webSites.map((site) => {
        const outDir = path.join(root, site.dir, "build", "web");
        const index = path.join(outDir, "index.html");
        const expected = built.hosting[site.name];
        if (!deps.fs.exists(index)) fail({ code: "HOSTING_ARTIFACT_MISMATCH", message: `${site.name}: no index.html in the downloaded artefact.` });
        let artifactHash;
        try { artifactHash = deps.hash.directory(outDir); }
        catch (e) { fail({ code: "HOSTING_ARTIFACT_MISMATCH", message: `${site.name}: ${e.message}` }); }
        const indexHash = deps.hash.file(index);
        if (artifactHash !== expected.artifactHash || indexHash !== expected.indexHash) {
          fail({ code: "HOSTING_ARTIFACT_MISMATCH", message: `${site.name} build differs from the one the build job produced.` });
        }
        return { ...site, outDir, artifactHash, indexHash };
      });
      say("  ✓ both web builds match the build manifest");
    }

    must(await driftVerdict());
    say("  ✓ no Git drift since the start");

    // Firebase CLI calls (all remote) run with the same allowlisted
    // environment (REQ-3-GHA-04).
    const cliEnv = childEnv;
    const firebaseCall = (args, opts = {}) =>
      deps.runFirebase(firebase.firebaseCli, args, { timeoutMs: 120_000, env: cliEnv, ...opts });

    if (phase === "expand") {
      // The target project's registered app config is the authority on the
      // web config the build used (architect review L8 D1). Before any mutation.
      for (const site of webSites) {
        const sdk = await firebaseCall(
          ["apps:sdkconfig", "web", site.appId, "--project", profile.projectId, "--json"],
          // Keep the API key in memory for comparison, never surface it.
          { redact: (value) => value }
        );
        if (!sdk.ok) fail({ code: sdk.code, message: `${site.name} SDK config could not be read.` });
        must(checkWebSdkConfig({
          response: must(parseJsonOrRefuse(sdk.stdout, `${site.name} SDK config`)).value,
          apiKey: site.apiKey, appId: site.appId, senderId: site.senderId, projectId: profile.projectId,
        }));
      }
      say("  ✓ web config registered on the target project");
    }

    // ---- remote phases ----------------------------------------------------
    const rulesHash = `sha256:${deps.hash.file(path.join(root, "firestore.rules"))}`;
    const expectedNames = [...deps.exportedNames()].sort();
    if (expectedNames.length === 0) fail({ code: "FUNCTIONS_EXPORTS_EMPTY", message: "No compiled Functions exports found." });

    // preflight never touches the proof document (prod has none, §6.4).
    const store = phase === "preflight" ? null : deps.firestore(profile);
    const remote = deps.remoteClient(profile);
    const inspect = deps.inspect;

    async function remoteInventory(requireExpected = true) {
      const r = await firebaseCall(["functions:list", "--project", profile.projectId, "--json"]);
      if (!r.ok) fail({ code: r.code, message: `remote Functions inventory: ${r.message}` });
      const parsed = must(parseJsonOrRefuse(r.stdout, "remote Functions inventory")).value;
      if (requireExpected) must(checkRemoteFunctions({ response: parsed, expectedNames, profile }));
      return parsed;
    }

    async function remoteHealth() {
      let response;
      try { response = await deps.fetch(profile.healthUrl); }
      catch (e) { fail({ code: "HEALTH_UNREACHABLE", message: `Health is unreachable: ${e.message}` }); }
      if (!response.ok || (await response.text()).trim() !== "ok") {
        fail({ code: "HEALTH_FAILED", message: `Health returned HTTP ${response.status} or an unexpected body.` });
      }
    }

    async function remoteHosting(site, expectedIndexHash) {
      let response;
      try { response = await deps.fetch(site.url); }
      catch (e) { fail({ code: "HOSTING_UNREACHABLE", message: `${site.name} Hosting is unreachable: ${e.message}` }); }
      if (!response.ok) fail({ code: "HOSTING_FAILED", message: `${site.name} Hosting returned HTTP ${response.status}.` });
      const actual = createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex");
      if (actual !== expectedIndexHash) {
        fail({ code: "HOSTING_MISMATCH", message: `${site.name} remote index.html differs from the build.` });
      }
    }

    async function remoteProof() {
      try { return await store.getProof(); }
      catch (e) { return fail({ code: "REMOTE_PROOF_UNREADABLE", message: `Cannot read the deployment proof: ${e.message}` }); }
    }

    async function demoRecette(proof) {
      // REQ-3-RECETTE-01: the receipt lives in the proof document, written by
      // the recette phase of this very SHA. An expand rewrites the whole
      // document, so a receipt older than the current expand cannot survive.
      const receipt = proof?.recette;
      if (receipt?.gitSha !== localSha) {
        fail({ code: "DEMO_RECETTE_MISSING", message: "Contract requires the recette receipt of this SHA in the proof document; run the recette phase." });
      }
      const verifiedAt = proof.writtenAt;
      if (![receipt?.saleProposalId, receipt?.exchangeProposalId]
        .every((id) => typeof id === "string" && /^[A-Za-z0-9_-]{4,}$/.test(id))) {
        fail({ code: "DEMO_RECETTE_MISSING", message: "The demo receipt must name both proposal IDs." });
      }
      const sale = await store.proposalWithDelivery(receipt.saleProposalId);
      const exchange = await store.proposalWithDelivery(receipt.exchangeProposalId);
      must(checkDemoRecette({ receipt, verifiedAt, saleProposal: sale.proposal, saleDelivery: sale.delivery,
        saleLedger: sale.ledger, exchangeProposal: exchange.proposal, exchangeDelivery: exchange.delivery,
        exchangeLedger: exchange.ledger }));
      say("  ✓ sale and round-trip exchange confirmed by Firestore");
    }

    async function firebaseMutation(label, only) {
      // Fixed, versioned arguments that explicitly name the profile's project.
      const r = await firebaseCall(["deploy", "--only", only, "--project", profile.projectId, "--non-interactive"],
        { timeoutMs: 1_800_000 });
      if (!r.ok) fail({ code: r.code, message: `${label}: ${r.message}` });
      say(`  ✓ ${label}`);
    }

    if (phase === "preflight") {
      // REQ-3-PHASE-02: read-only towards the project. What expand would
      // refuse, it refuses now. It writes locally only functions/lib (rebuild), the lock and promotion-preflight.json
      // (published as an artefact). Not done here: the explicit IAM
      // permission check of IAM-02 (the reads below only prove read access).
      const inventory = await remoteInventory(false);
      must(checkMigrationSafety({ response: inventory, localEndpoints: await deps.localEndpoints(), profile }));
      const { deletions } = must(checkDeletionPlan({ response: inventory, expectedNames, profile }));
      try {
        for (const site of profile.hosting) await inspect.hosting(remote, site.site);
        await inspect.rules(remote);
      } catch (e) {
        if (e instanceof DeployRefusal) throw e;
        fail({ code: "REMOTE_READ_FAILED", message: `Read-only preflight could not read the project: ${e.message}` });
      }
      say(`  ✓ remote read: ${inventory.result.length} Functions, ${profile.hosting.length} Hosting sites, active Rules` +
        `${deletions.length ? `; expand would delete: ${deletions.join(", ")}` : ""}`);
    } else if (phase === "expand") {
      // Capture immutable remote revisions and the old source archives before
      // the first mutation. If any read fails, nothing ships.
      const beforeInventory = await remoteInventory(false);
      const previousNames = beforeInventory.result.map((row) => row.id);
      if (previousNames.length === 0 || previousNames.some((name) => typeof name !== "string")) {
        fail({ code: "ROLLBACK_SNAPSHOT_INCOMPLETE", message: "Cannot enumerate prior Functions for rollback." });
      }
      const rollbackDir = path.join(stateDir, `rollback-before-${localSha.slice(0, 8)}-${deps.now()}`);
      deps.fs.mkdirp(rollbackDir);
      let previous;
      try {
        previous = {
          project: profile.projectId, beforeGitSha: localSha, capturedAt: new Date(deps.now()).toISOString(),
          functions: await inspect.functionSet(remote, previousNames, null, path.join(rollbackDir, "sources")),
          hosting: Object.fromEntries(await Promise.all(profile.hosting.map(async (site) =>
            [site.name, await inspect.hosting(remote, site.site)]))),
          rules: await inspect.rules(remote),
        };
        for (const bucket of new Set(previous.functions.map((fn) => fn.source.bucket))) {
          await remote.bucketVersioning(bucket);
        }
      } catch (e) {
        if (e instanceof DeployRefusal) throw e;
        fail({ code: "ROLLBACK_SNAPSHOT_INCOMPLETE", message: `No remote mutation performed: ${e.message}` });
      }
      deps.fs.writeText(path.join(rollbackDir, "manifest.json"), JSON.stringify(previous, null, 2) + "\n");
      say(`  ✓ rollback snapshot captured: ${path.relative(root, rollbackDir)}`);

      // REQ-3-DEL-02 then DEL-01, both before ANY mutation.
      must(checkMigrationSafety({ response: beforeInventory, localEndpoints: await deps.localEndpoints(), profile }));
      const { deletions } = must(checkDeletionPlan({ response: beforeInventory, expectedNames, profile }));
      for (const name of deletions) {
        const r = await firebaseCall(["functions:delete", name, "--region", profile.region,
          "--project", profile.projectId, "--force"], { timeoutMs: 600_000 });
        if (!r.ok) fail({ code: r.code, message: `delete ${name}: ${r.message}` });
        const after = await remoteInventory(false);
        if (after.result.some((row) => String(row?.id ?? row?.name ?? "").split("/").at(-1) === name)) {
          fail({ code: "FUNCTION_DELETE_UNCONFIRMED", message: `${name} is still listed after deletion.` });
        }
        say(`  ✓ deleted ${name}`);
      }

      await firebaseMutation("Firestore indexes", "firestore:indexes");
      await firebaseMutation("Functions", "functions");
      // The predeploy hook rebuilds: the shipped payload must be the tested one.
      if (deps.hash.functions(firebaseConfig).hash !== artefact.hash) {
        fail({ code: "ARTIFACT_DRIFT", message: "Functions payload changed during deployment; no expand proof written." });
      }
      await remoteInventory();
      await remoteHealth();
      let remoteFunctions;
      try { remoteFunctions = await inspect.functionSet(remote, expectedNames, artefact.hash, null, profile.remoteFunctionsEnv); }
      catch (e) { fail({ code: "FUNCTIONS_SOURCE_MISMATCH", message: e.message }); }
      const remoteHostingProof = {};
      for (const site of hosting) {
        if (deps.hash.directory(site.outDir) !== site.artifactHash) {
          fail({ code: "HOSTING_ARTIFACT_DRIFT", message: `${site.name} build changed before deployment.` });
        }
        await firebaseMutation(`${site.name} Hosting`, `hosting:${site.name}`);
        await remoteHosting(site, site.indexHash);
        try { remoteHostingProof[site.name] = await inspect.hosting(remote, site.site, site.outDir); }
        catch (e) { fail({ code: "HOSTING_BUNDLE_MISMATCH", message: e.message }); }
      }
      const currentRules = await inspect.rules(remote);
      if (currentRules.ruleset !== previous.rules.ruleset) {
        fail({ code: "RULES_MOVED_DURING_EXPAND", message: "The active Rules release changed during expand; contract is blocked." });
      }
      must(await driftVerdict());
      try {
        await store.setProof({
          project: profile.projectId, phase: "expand", status: "verified",
          gitSha: localSha, branch, functionsArtifactHash: artefact.hash,
          hostingArtifactHashes: Object.fromEntries(hosting.map((site) => [site.name, site.artifactHash])),
          hostingIndexHashes: Object.fromEntries(hosting.map((site) => [site.name, site.indexHash])),
          remoteFunctions,
          remoteHosting: remoteHostingProof,
          rulesBefore: previous.rules,
          rollbackSnapshot: path.relative(root, rollbackDir),
          functionNames: expectedNames, verifiedAt: new Date(deps.now()).toISOString(),
          writtenAt: store.serverTimestamp(),
        });
      } catch (e) {
        fail({ code: "REMOTE_PROOF_WRITE_FAILED", message: `Functions expanded, but the proof could not be written: ${e.message}` });
      }
      must(checkContractPrerequisite({ phase: "contract", proof: await remoteProof(), gitSha: localSha,
        functionsArtifactHash: artefact.hash, projectId: profile.projectId }));
      say("  ✓ authoritative expand proof recorded in Firestore");
    } else {
      const proof = await remoteProof();
      must(checkContractPrerequisite({ phase: "contract", proof, gitSha: localSha,
        functionsArtifactHash: artefact.hash, projectId: profile.projectId }));
      await remoteInventory();
      await remoteHealth();
      try {
        const liveFunctions = await inspect.functionSet(remote, expectedNames, artefact.hash, null, profile.remoteFunctionsEnv);
        inspect.compareRevisions(proof.remoteFunctions, liveFunctions);
      } catch (e) { fail({ code: "FUNCTIONS_SOURCE_MISMATCH", message: e.message }); }
      for (const site of profile.hosting) {
        const indexHash = proof?.hostingIndexHashes?.[site.name];
        if (!/^[0-9a-f]{64}$/.test(String(indexHash ?? ""))) {
          fail({ code: "HOSTING_PROOF_INCOMPLETE", message: `${site.name} Hosting index hash absent from the expand proof.` });
        }
        await remoteHosting(site, indexHash);
        let live;
        try { live = await inspect.hosting(remote, site.site); }
        catch (e) { fail({ code: "HOSTING_BUNDLE_UNREADABLE", message: e.message }); }
        if (live.artifactHash !== proof.remoteHosting?.[site.name]?.artifactHash ||
            live.version !== proof.remoteHosting?.[site.name]?.version) {
          fail({ code: "HOSTING_BUNDLE_MOVED", message: `${site.name} Hosting release differs from the verified expand.` });
        }
      }
      if (phase === "recette") {
        await runRecette({ profile, sha: localSha, proof, io: deps.recette(profile, store), say, fail });
      } else if (phase === "contract") {
        await demoRecette(proof);
        const beforeRules = await inspect.rules(remote);
        if (beforeRules.ruleset !== proof.rulesBefore?.ruleset) {
          fail({ code: "RULES_MOVED_SINCE_EXPAND", message: "Active Rules changed since expand; contract requires a new review." });
        }
        await firebaseMutation("Firestore Rules", "firestore:rules");
        let activeRules;
        try { activeRules = await inspect.rules(remote, readText("firestore.rules")); }
        catch (e) { fail({ code: "RULES_CONTENT_MISMATCH", message: e.message }); }
        try {
          await store.updateProof({
            contract: { gitSha: localSha, rulesHash, ruleset: activeRules.ruleset, verifiedAt: new Date(deps.now()).toISOString() },
            contractedAt: store.serverTimestamp(),
          });
        } catch (e) {
          fail({ code: "CONTRACT_PROOF_WRITE_FAILED", message: `Rules deployed, but the contract record could not be written: ${e.message}` });
        }
      } else {
        must(checkContractRecord({ proof, gitSha: localSha, rulesHash, projectId: profile.projectId }));
        try {
          const liveRules = await inspect.rules(remote, readText("firestore.rules"));
          if (liveRules.ruleset !== proof.contract.ruleset) throw new Error("Active Rules release moved since contract");
        } catch (e) { fail({ code: "RULES_CONTENT_MISMATCH", message: e.message }); }
      }
    }

    // REQ-3-PROMO-02: what a successful staging run vouches for, published by
    // deploy.yml as `promotion-<phase>`. Written only once the phase passed.
    const promotion = path.join(stateDir, `promotion-${phase}.json`);
    deps.fs.writeText(promotion, JSON.stringify({
      project: profile.projectId, profile: profile.name, phase, sha: localSha,
      functionsArtifactHash: artefact.hash, at: new Date(deps.now()).toISOString(),
    }, null, 2) + "\n");

    const release = deps.lock.release(ownedLockUuid);
    ownedLockUuid = null;
    must(concludeRelease(release));
    say(`\n✅ ${phase} passed — ${localSha.slice(0, 8)} on ${profile.projectId}.`);
    return { ok: true, phase, project: profile.projectId, stage: "deploy", promotion };
  } catch (e) {
    // A controlled refusal releases the lock it owns; a crash keeps it, and
    // that asymmetry is deliberate. The ORIGINAL cause keeps top billing.
    if (e instanceof DeployRefusal && ownedLockUuid) {
      const release = deps.lock.release(ownedLockUuid);
      ownedLockUuid = null;
      const combined = combineFailureWithRelease(e.verdict, release);
      throw combined === e.verdict ? e : new DeployRefusal(combined);
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Real dependencies
// ---------------------------------------------------------------------------

/**
 * The Flutter tool, run the way `bin/flutter` (bin/internal/shared.sh) runs
 * it: the SDK's own Dart on the cached tool snapshot, with
 * `--packages=<root>/packages/flutter_tools/.dart_tool/package_config.json`.
 *
 * Only Dart and the snapshot are required. The official release archives
 * (checked for linux 3.35.3, 19/12/2026) ship the workspace config at
 * `<root>/.dart_tool/` and NOT at that path, and `flutter --version` does
 * not create it: the tool's own PubDependencies artefact does, on the first
 * `pub get`. Until then the launcher passes a path that does not exist, and
 * a snapshot start does not read it (`--version` and a first `pub get`
 * verified). Requiring it refused a working SDK on the first CI expand
 * (run 50415782759, TOOL_MISSING).
 */
export function flutterRuntime(env, platform = process.platform, exists = fs.existsSync) {
  const root = env.FLUTTER_ROOT;
  if (!root || !path.isAbsolute(root)) return null;
  const dart = path.join(root, "bin", "cache", "dart-sdk", "bin", platform === "win32" ? "dart.exe" : "dart");
  const snapshot = path.join(root, "bin", "cache", "flutter_tools.snapshot");
  const packages = path.join(root, "packages", "flutter_tools", ".dart_tool", "package_config.json");
  return [dart, snapshot].every((p) => exists(p)) ? { root, dart, snapshot, packages } : null;
}

/** Arguments for the SDK's Dart, in the launcher's order (bin/internal/shared.sh). */
export function flutterToolArgs(runtime, args) {
  return [`--packages=${runtime.packages}`, runtime.snapshot, ...args];
}

export function hashDirectory(dir) {
  const hash = createHash("sha256");
  let count = 0;
  function walk(base, rel = "") {
    for (const entry of fs.readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const name = path.posix.join(rel, entry.name);
      const full = path.join(base, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Hosting symlink refused: ${name}`);
      if (entry.isDirectory()) walk(full, name);
      else if (entry.isFile()) {
        hash.update(name).update("\0").update(fs.readFileSync(full)).update("\0");
        count += 1;
      }
    }
  }
  walk(dir);
  if (count === 0) throw new Error(`Empty Hosting build: ${dir}`);
  return `sha256:${hash.digest("hex")}`;
}

/**
 * Reads `{ platform, region, kind }` of every exported Function from the
 * compiled code's `__endpoint` metadata, in a CHILD process (loading the code
 * runs it). In the deploy stage this is the lib that stage compiled from its
 * own checkout: the same code firebase-tools' discovery loads (REQ-3-GHA-05).
 */
async function readLocalEndpoints(root, env) {
  const script = [
    "const m = require(process.argv[1]);",
    "const out = {};",
    "for (const [name, fn] of Object.entries(m)) {",
    "  const e = fn && fn.__endpoint; if (!e) continue;",
    "  const kinds = ['httpsTrigger','callableTrigger','eventTrigger','scheduleTrigger','taskQueueTrigger','blockingTrigger'];",
    "  const kind = kinds.find((k) => Object.prototype.hasOwnProperty.call(e, k)) || null;",
    "  const region = Array.isArray(e.region) ? e.region.join(',') : (e.region ?? null);",
    "  out[name] = { platform: e.platform ?? null, region, kind };",
    "}",
    "process.stdout.write(JSON.stringify(out));",
  ].join("\n");
  const r = await runCommand(process.execPath, ["-e", script, path.join(root, "functions", "lib", "index.js")], {
    cwd: path.join(root, "functions"),
    env: { PATH: env.PATH ?? env.Path ?? "", SystemRoot: env.SystemRoot ?? "", GCLOUD_PROJECT: "local-endpoint-discovery" },
    timeoutMs: 120_000,
    redact: redactSecrets,
  });
  if (!r.ok) throw new DeployRefusal({ code: "LOCAL_ENDPOINTS_UNREADABLE", message: r.message });
  const parsed = parseJsonOrRefuse(r.stdout, "local Functions endpoints");
  if (!parsed.ok) throw new DeployRefusal(parsed);
  return parsed.value;
}

export function realDeps({ root = ROOT, env = process.env } = {}) {
  const stateDir = path.join(root, ".deploy");
  const lockFile = path.join(stateDir, "lock.json");
  const configHome = fs.mkdtempSync(path.join(os.tmpdir(), "pharmapp-firebase-home-"));
  const fromFunctions = createRequire(path.join(root, "functions", "package.json"));
  let firestoreHandle = null;
  return {
    root,
    stateDir,
    env,
    pid: process.pid,
    hostname: os.hostname(),
    now: () => Date.now(),
    say: (line = "") => console.log(redactSecrets(String(line), recettePasswords(env))),
    fs: {
      readText: (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } },
      writeText: (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); },
      mkdirp: (dir) => fs.mkdirSync(dir, { recursive: true }),
      exists: (file) => fs.existsSync(file),
    },
    git: (args) => runCommand("git", args, { cwd: root, timeoutMs: 60_000, redact: redactSecrets }),
    lock: {
      read: () => readLock(lockFile),
      acquire: (meta) => acquireLock(lockFile, meta),
      release: (uuid) => releaseOwnLock(lockFile, uuid),
    },
    npmRuntime: () => resolveNpmRuntime(env),
    bootstrapTools: (npmCli) => ({
      node: process.version,
      npm: probeTool(process.execPath, [npmCli, "--version"], { cwd: root, redact: redactSecrets }),
      java: probeTool("java", ["-version"], { cwd: root, redact: redactSecrets }),
      flutter: flutterRuntime(env)?.root ?? null,
    }),
    runNpm: (npmCli, args, opts) => runNpm(npmCli, args, { cwd: root, redact: redactSecrets, ...opts }),
    resolveFirebaseCli: () => resolveFirebaseCli(path.join(root, "tools", "deploy")),
    runFirebase: (firebaseCli, args, opts) => runFirebase(firebaseCli, args, { cwd: root, redact: redactSecrets, ...opts }),
    // REQ-3-GHA-04: allowlisted variables, empty HOME. Used for npm and the CLI of
    // the deploy stage (npm and the Firebase CLI), not only the CLI.
    isolatedEnv: () => firebaseChildEnv(env, configHome),
    flutter: {
      runtime: () => flutterRuntime(env),
      run: (runtime, args, { cwd, timeoutMs }) => runCommand(runtime.dart,
        flutterToolArgs(runtime, args),
        { cwd, env: { ...env, FLUTTER_ROOT: runtime.root }, timeoutMs, redact: redactSecrets }),
    },
    hash: {
      functions: (firebaseConfig) => hashFunctionsArtifact(path.join(root, "functions"), functionsIgnoreGlobs(firebaseConfig)),
      directory: hashDirectory,
      file: (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
      text: (text) => createHash("sha256").update(String(text), "utf8").digest("hex"),
    },
    exportedNames: () => exportedNames(fs.readFileSync(path.join(root, "functions", "lib", "index.js"), "utf8")),
    localEndpoints: () => readLocalEndpoints(root, env),
    fetch: (url) => fetch(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" }),
    firestore: (profile) => {
      if (!profile.proofDocId) {
        throw new DeployRefusal({ code: "PROOF_LOCATION_UNDECIDED", message: `No proof document for profile '${profile.name}' (contract §6.4).` });
      }
      if (!firestoreHandle) {
        const { initializeApp, applicationDefault, getApps } = fromFunctions("firebase-admin/app");
        const { getFirestore, FieldValue } = fromFunctions("firebase-admin/firestore");
        if (getApps().length === 0) initializeApp({ credential: applicationDefault(), projectId: profile.projectId });
        firestoreHandle = { db: getFirestore(), FieldValue };
      }
      const { db, FieldValue } = firestoreHandle;
      const proofRef = db.collection("deployment_proofs").doc(profile.proofDocId);
      return {
        getProof: async () => { const snap = await proofRef.get(); return snap.exists ? snap.data() : null; },
        setProof: (data) => proofRef.set(data),
        updateProof: (data) => proofRef.update(data),
        serverTimestamp: () => FieldValue.serverTimestamp(),
        proposalWithDelivery: async (id) => {
          const proposalSnap = await db.collection("exchange_proposals").doc(id).get();
          const proposal = proposalSnap.exists ? proposalSnap.data() : null;
          const deliveryId = proposal?.deliveryId;
          const deliverySnap = typeof deliveryId === "string" ? await db.collection("deliveries").doc(deliveryId).get() : null;
          const ledgerSnap = typeof deliveryId === "string" ?
            await db.collection("ledger").where("deliveryId", "==", deliveryId).get() : null;
          return { proposal, delivery: deliverySnap?.exists ? { id: deliverySnap.id, ...deliverySnap.data() } : null,
            ledger: ledgerSnap?.docs.map((doc) => doc.data()) ?? [] };
        },
      };
    },
    // L5: the recette's only door to the project. Admin reads, Admin writes
    // limited to the reseed transaction (marker re-checked inside it), and
    // the real callables / client Rules under the fixture accounts' tokens.
    recette: (profile, store) => {
      const fx = profile.recette;
      if (!fx || !firestoreHandle) {
        throw new DeployRefusal({ code: "RECETTE_NOT_CONFIGURED", message: `Profile '${profile.name}' has no recette fixtures.` });
      }
      const { db } = firestoreHandle;
      const apiKey = env[fx.apiKeyEnv];
      const roles = ["seller", "buyer", "courier"];
      async function request(url, init = {}) {
        const response = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${body.error?.message ?? body.error?.status ?? "request failed"}`);
        return body;
      }
      const get = async (p) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; };
      const list = async (q) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      const docUrl = (p) => `https://firestore.googleapis.com/v1/projects/${profile.projectId}/databases/(default)/documents/${p}`;
      // The seller publishes (or withdraws) its lot itself, through client
      // Rules, as the app does; the Admin read-back proves it persisted.
      async function setPublication(token, lotId, published) {
        const url = new URL(docUrl(`pharmacy_inventory/${lotId}`));
        // A withdrawal touches only the flag: maxExchangeQuantity is left as is.
        const fields = published ? ["availableForExchange", "maxExchangeQuantity"] : ["availableForExchange"];
        for (const field of [...fields.map((f) => `availabilitySettings.${f}`), "updatedAt"]) {
          url.searchParams.append("updateMask.fieldPaths", field);
        }
        await request(url, {
          method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ fields: {
            availabilitySettings: { mapValue: { fields: {
              availableForExchange: { booleanValue: published },
              ...(published ? { maxExchangeQuantity: { integerValue: "10" } } : {}),
            } } },
            updatedAt: { timestampValue: new Date().toISOString() },
          } }),
        });
        const after = await get(`pharmacy_inventory/${lotId}`);
        if (after?.availabilitySettings?.availableForExchange !== published) {
          throw new Error(`${published ? "Publication" : "Withdrawal"} did not persist through client Rules.`);
        }
      }
      async function fixtureState() {
        const state = { users: {}, profiles: {}, wallets: {}, lots: {} };
        for (const role of roles) {
          state.users[role] = await get(`users/${fx.uids[role]}`);
          state.profiles[role] = await get(`${role === "courier" ? "couriers" : "pharmacies"}/${fx.uids[role]}`);
          state.wallets[role] = await get(`wallets/${fx.uids[role]}`);
        }
        for (const role of ["seller", "buyer"]) state.lots[role] = await get(`pharmacy_inventory/${fx.lots[role]}`);
        return state;
      }
      return {
        now: () => Date.now(),
        signIn: async (role) => {
          const email = env[`${fx.credentialsEnvPrefix}_${role.toUpperCase()}_EMAIL`];
          const password = env[`${fx.credentialsEnvPrefix}_${role.toUpperCase()}_PASSWORD`];
          if (!apiKey || !email || !password) {
            throw new Error(`${fx.apiKeyEnv} and ${fx.credentialsEnvPrefix}_${role.toUpperCase()}_EMAIL/_PASSWORD must be set.`);
          }
          const r = await request(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password, returnSecureToken: true }),
          });
          if (r.localId !== fx.uids[role] || typeof r.idToken !== "string") throw new Error("signed-in UID differs from the profile's fixture UID.");
          return r.idToken;
        },
        call: async (name, token, data) => {
          const r = await request(`${fx.functionsBaseUrl}/${name}`, {
            method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ data }),
          });
          if (!Object.hasOwn(r, "result")) throw new Error("callable response has no result.");
          return r.result;
        },
        read: get,
        inFlight: async () => {
          const pharmacies = [fx.uids.seller, fx.uids.buyer];
          const proposals = new Map();
          const deliveries = new Map();
          for (const field of ["fromPharmacyId", "toPharmacyId"]) {
            for (const uid of pharmacies) {
              for (const p of await list(db.collection("exchange_proposals").where(field, "==", uid))) proposals.set(p.id, p);
              for (const d of await list(db.collection("deliveries").where(field, "==", uid))) deliveries.set(d.id, d);
            }
          }
          for (const d of await list(db.collection("deliveries").where("courierId", "==", fx.uids.courier))) deliveries.set(d.id, d);
          for (const p of proposals.values()) {
            if (typeof p.deliveryId !== "string" || deliveries.has(p.deliveryId)) continue;
            const d = await get(`deliveries/${p.deliveryId}`);
            if (d) deliveries.set(p.deliveryId, { id: p.deliveryId, ...d });
          }
          return { proposals: [...proposals.values()], deliveries: [...deliveries.values()] };
        },
        fixtureState,
        reseed: (writes) => db.runTransaction((tx) => applyReseedInTx({ tx, db, writes, marker: fx.marker })),
        publishLot: (token, lotId) => setPublication(token, lotId, true),
        unpublishLot: (token, lotId) => setPublication(token, lotId, false),
        readLotAsClient: async (token, lotId) => {
          const item = await request(docUrl(`pharmacy_inventory/${lotId}`), { headers: { Authorization: `Bearer ${token}` } });
          if (item.fields?.pharmacyId?.stringValue !== fx.uids.seller ||
              item.fields?.availabilitySettings?.mapValue?.fields?.availableForExchange?.booleanValue !== true) {
            throw new Error("The buyer cannot read the published seller lot through client Rules.");
          }
        },
        snapshot: async () => {
          const state = await fixtureState();
          const inventory = {};
          for (const role of ["seller", "buyer"]) {
            inventory[role] = await list(db.collection("pharmacy_inventory").where("pharmacyId", "==", fx.uids[role]));
          }
          return { wallets: state.wallets, lots: state.lots, inventory };
        },
        clearReceipt: () => store.updateProof({ recette: firestoreHandle.FieldValue.delete() }),
        progress: (data) => store.updateProof({ recetteProgress: data }),
        receipt: (data) => store.updateProof({ recette: data }),
      };
    },
    remoteClient: (profile) => {
      const { applicationDefault } = fromFunctions("firebase-admin/app");
      return remoteClient(applicationDefault(), profile);
    },
    inspect: {
      functionSet: inspectFunctionSet,
      compareRevisions: compareFunctionRevisions,
      hosting: inspectHosting,
      rules: inspectRules,
    },
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function printRefusal(verdict) {
  console.error("\n❌ REFUSED [" + verdict.code + "]\n");
  console.error("   " + redactSecrets(String(verdict.message), recettePasswords(process.env)).split("\n").join("\n   "));
  console.error("");
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--release-lock")) {
    const confirm = argv.find((a) => a.startsWith("--confirm-uuid="));
    const verdict = releaseLockManually(path.join(ROOT, ".deploy", "lock.json"), {
      confirmUuid: confirm ? confirm.split("=")[1] : undefined,
    });
    if (!verdict.ok) { printRefusal(verdict); process.exit(1); }
    console.log(verdict.released ? "Deployment lock released." : verdict.message);
    process.exit(0);
  }
  try {
    await runDeploy({ argv, deps: realDeps() });
    process.exit(0);
  } catch (e) {
    if (e instanceof DeployRefusal) { printRefusal(e.verdict); process.exit(1); }
    throw e; // a crash: the lock, if any, is kept for a human
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

