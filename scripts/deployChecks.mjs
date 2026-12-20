import {
  ALL_PHASES,
  DEPLOY_WORKFLOW_REF,
  FORBIDDEN_FUNCTIONS_ENV_KEYS,
  FORBIDDEN_WEB_DEFINES,
  WEB_INIT_DEFINES,
  knownProjectIds,
  PROFILES,
  profileForProject,
} from "./deployProfiles.mjs";

/**
 * deployChecks — pure decision layer for `deploy.mjs`.
 *
 * Every function takes already-collected inputs and returns a verdict. None
 * of them runs a command, reads the network or touches Firebase, so the
 * refusals can be tested exhaustively without a project, credentials or a
 * dirty tree.
 *
 * The split exists because a deployment gate is worth exactly what it
 * declines. Refusals exercised once by hand, on the day they are written,
 * quietly stop refusing.
 */

/** Every phase name known to any profile (profiles narrow it further). */
export const PHASES = ALL_PHASES;

/**
 * The exact `functions.predeploy` this repository requires, in order.
 *
 * Compared literally rather than by substring: a hook reading
 * `npm run build --workspace=other` contains "run build" and would satisfy a
 * loose check while building the wrong thing.
 */
export const REQUIRED_PREDEPLOY = Object.freeze([
  "npm --prefix functions run build",
  "npm --prefix functions run verify:exports",
]);

/**
 * Patterns allowed in `functions.ignore`.
 *
 * An allowlist rather than a search for "lib": Firebase matches these as
 * globs, so `**`, `*`, `l*` or `**\/*.js` all exclude the compiled output
 * without containing the word. Proving a pattern safe would mean
 * reimplementing Firebase's matcher; refusing anything we did not explicitly
 * vet is the honest alternative, and adding a pattern here is a deliberate,
 * reviewable act.
 */
export const ALLOWED_FUNCTIONS_IGNORE = Object.freeze([
  "node_modules",
  ".git",
  // `*-debug.log` covers firestore-debug.log, firebase-debug.log,
  // functions-debug.log … — the emulator logs that a preflight Rules run
  // writes into the tree BEFORE the artefact is hashed. Not excluding them
  // made the hash capture a per-run log and stop being reproducible.
  "*-debug.log",
  // Demo fixture backups may contain credentials. .gitignore is not used by
  // Firebase's Functions packager, so this exclusion must be explicit.
  ".demo-backups",
  "firebase-debug.log",
  "firebase-debug.*.log",
  ".runtimeconfig.json",
]);

/**
 * Patterns `functions.ignore` MUST contain. `node_modules`/`.git` keep the
 * upload from carrying hundreds of MB and the git history; `*-debug.log` keeps
 * the artefact hash deterministic across runs.
 */
export const REQUIRED_FUNCTIONS_IGNORE = Object.freeze(["node_modules", ".git", "*-debug.log", ".demo-backups"]);

function refuse(code, message) {
  return { ok: false, code, message };
}
const accept = (detail = {}) => ({ ok: true, ...detail });

// ---------------------------------------------------------------------------

export function checkPhase(phase, profile) {
  const allowed = profile?.phases ?? PHASES;
  if (!phase) {
    return refuse("PHASE_MISSING", `A phase is required. One of: ${allowed.join(", ")}.`);
  }
  if (!allowed.includes(phase)) {
    return refuse("PHASE_UNKNOWN", `Unknown phase '${phase}'${profile ? ` for profile '${profile.name}'` : ""}. One of: ${allowed.join(", ")}.`);
  }
  return accept({ phase });
}

/** Resolves the versioned profile of an exact project id (L1). */
export function checkProject(project) {
  if (!project) {
    return refuse("PROJECT_MISSING", "--project is required; this script never guesses a target.");
  }
  const profile = profileForProject(project);
  if (!profile) {
    return refuse(
      "PROFILE_UNKNOWN",
      `Refusing to target '${project}': no deployment profile. Known projects: ` +
        `${knownProjectIds().join(", ")}.`
    );
  }
  return accept({ project, profile });
}

/**
 * REQ-3-RUN-01 — outside `preflight`, only the reviewed workflow on `main`,
 * inside the GitHub environment matching the profile, may run a phase. A
 * guard against mistakes (a local `expand`, a dispatch with the wrong
 * environment), NOT a security boundary: anyone can set these variables.
 * The boundary is WIF + D6.
 *
 * `PHARMAPP_DEPLOY_ENVIRONMENT` is set by the workflow from the same
 * expression as the job's `environment:` (GitHub exposes no variable for it).
 *
 * Exception (contract v3.3, REQ-3-CI-01): the `build` stage of any phase is
 * accepted in ANY GitHub Actions workflow, whatever its workflow ref or
 * declared environment. That stage refuses the OIDC request variables and
 * GOOGLE_APPLICATION_CREDENTIALS (BUILD_HAS_IDENTITY, checked right after),
 * makes no call to any Firebase/GCP project (it does download npm, pub and
 * Flutter packages, and the Rules suite runs a local emulator on a demo
 * project) and returns before any project operation;
 * ci.yml runs it on every push and pull request. Locally it stays
 * refused (NOT_IN_CI): only `preflight` runs outside Actions. The `deploy`
 * stage keeps all three conditions.
 */
export function checkRunContext({ phase, profile, env, stage = null }) {
  // A preflight's deploy stage reads the project with an identity
  // (REQ-3-PHASE-02): it gets the same guard as the mutating phases.
  if (phase === "preflight" && stage !== "deploy") return accept({ ci: env?.GITHUB_ACTIONS === "true" });
  if (env?.GITHUB_ACTIONS !== "true") {
    return refuse("NOT_IN_CI", `Phase '${phase}' runs only in GitHub Actions (deploy.yml). Locally, only 'preflight' is allowed.`);
  }
  if (stage === "build") return accept({ ci: true });
  if (env?.GITHUB_WORKFLOW_REF !== DEPLOY_WORKFLOW_REF) {
    return refuse("WRONG_WORKFLOW", `Phase '${phase}' runs only from ${DEPLOY_WORKFLOW_REF}; got '${env?.GITHUB_WORKFLOW_REF ?? "<unset>"}'.`);
  }
  if (env?.PHARMAPP_DEPLOY_ENVIRONMENT !== profile.githubEnvironment) {
    return refuse(
      "WRONG_ENVIRONMENT",
      `Profile '${profile.name}' requires GitHub environment '${profile.githubEnvironment}'; ` +
        `the workflow declared '${env?.PHARMAPP_DEPLOY_ENVIRONMENT ?? "<unset>"}'.`
    );
  }
  return accept({ ci: true });
}

/** D5: remote phases of a profile stay closed until a reviewed change opens them. */
export function checkRemotePhaseEnabled({ phase, profile }) {
  if (phase === "preflight" || profile.remotePhasesEnabled === true) return accept();
  return refuse(
    "PHASE_NOT_ENABLED_FOR_PROFILE",
    `Phase '${phase}' is not enabled for profile '${profile.name}' (step-3 contract D5: no ` +
      `application mutation of production before step 4).`
  );
}

/**
 * REQ-3-PROMO-02/04 and REQ-3-PROD-03 are not implemented yet (no promotion
 * check against the staging runs, no rollback upload before the first
 * mutation). Until they are, an expand of a profile that requires promotion
 * is refused HERE, independently of `remotePhasesEnabled`: flipping that flag
 * alone must not open an unchecked production expand (architect review L3,
 * MINEUR F). Remove this refusal in the change that implements them.
 */
export function checkPromotionImplemented({ phase, profile }) {
  if (phase === "expand" && profile.promotionRequired === true) {
    return refuse(
      "PROMOTION_CHECK_NOT_IMPLEMENTED",
      `Expand of profile '${profile.name}' needs the promotion checks (REQ-3-PROMO-02/04) and the ` +
        `pre-mutation rollback upload (REQ-3-PROD-03), which are not implemented.`
    );
  }
  return accept();
}

/**
 * REQ-3-GHA-03/04 — a CI run is split in two stages, each its own job:
 *   build   no identity: installs with scripts, tests, builds, hashes, and
 *           writes the build manifest the deploy stage will hold it to;
 *   deploy  the only stage with an identity: installs with --ignore-scripts,
 *           checks the artefact against the manifest, talks to the project.
 * Locally, only `preflight` runs (REQ-3-RUN-01) and it runs as one piece
 * with no identity and no remote access: `stage` stays null.
 */
export const STAGES = Object.freeze(["build", "deploy"]);

export function checkStage({ stage, ci }) {
  if (stage === undefined || stage === null) {
    if (ci) return refuse("STAGE_REQUIRED", "In GitHub Actions, give --stage=build or --stage=deploy (one job each).");
    return accept({ stage: null });
  }
  if (!STAGES.includes(stage)) {
    return refuse("STAGE_UNKNOWN", `Unknown stage '${stage}'. Known stages: ${STAGES.join(", ")}.`);
  }
  if (stage === "deploy" && !ci) {
    return refuse("DEPLOY_STAGE_NOT_IN_CI", "The deploy stage carries an identity; it runs only in deploy.yml.");
  }
  return accept({ stage });
}

/** Variables that carry, or can mint, an identity in a GitHub job. */
export const OIDC_REQUEST_VARS = Object.freeze(["ACTIONS_ID_TOKEN_REQUEST_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL"]);

/**
 * The build stage must have no identity at all; the deploy stage must have
 * been started with the OIDC request variables and GITHUB_TOKEN removed
 * (`env -u …` in deploy.yml), so neither this process nor anything it loads
 * in-process reads them from the environment.
 *
 * Honest limit (REQ-3-GHA-05): google-github-actions/auth writes the OIDC
 * request token and URL IN CLEAR into the credentials file named by
 * GOOGLE_APPLICATION_CREDENTIALS (src/client/workload_identity_federation.ts
 * at the pinned SHA). Whatever can read that file can mint tokens until the
 * job ends. Removing the variables narrows the exposure; it does not close it.
 */
export function checkStageIdentity({ stage, env }) {
  if (stage === "build") {
    const present = [...OIDC_REQUEST_VARS, "GOOGLE_APPLICATION_CREDENTIALS"].filter((k) => env?.[k] !== undefined);
    if (present.length) {
      return refuse("BUILD_HAS_IDENTITY", `The build stage must run without identity; found ${present.join(", ")}.`);
    }
  }
  if (stage === "deploy") {
    const present = [...OIDC_REQUEST_VARS, "GITHUB_TOKEN"].filter((k) => env?.[k] !== undefined);
    if (present.length) {
      return refuse("DEPLOY_ENV_NOT_SCRUBBED", `Start the deploy stage without ${present.join(", ")} (env -u in deploy.yml).`);
    }
  }
  return accept();
}

/** Version of the build manifest layout; bumped on any shape change. */
export const BUILD_MANIFEST_SCHEMA = 1;

/**
 * Canonical fingerprint of a site's dart-defines: sorted `KEY=value` lines.
 * The manifest stores this, not the values: the deploy stage recomputes it
 * from the same repository variables and compares.
 */
export function webDefinesFingerprint(defines, hashHex) {
  const canonical = Object.keys(defines).sort().map((k) => `${k}=${defines[k]}`).join("\n");
  return `sha256:${hashHex(canonical)}`;
}

/**
 * REQ-3-GHA-04 — the deploy stage accepts the build job's output only if the
 * manifest names this very run: same project, profile, phase and SHA, and,
 * for expand, the same web defines for every site of the profile.
 */
export function checkBuildManifest({ manifest, profile, phase, sha, webFingerprints = null }) {
  if (!manifest || typeof manifest !== "object") {
    return refuse("BUILD_MANIFEST_MISSING", "No build manifest: the deploy stage runs only on the build job's artefact.");
  }
  const mismatches = [];
  if (manifest.schema !== BUILD_MANIFEST_SCHEMA) mismatches.push(`schema ${manifest.schema}`);
  if (manifest.project !== profile.projectId) mismatches.push(`project ${manifest.project}`);
  if (manifest.profile !== profile.name) mismatches.push(`profile ${manifest.profile}`);
  if (manifest.phase !== phase) mismatches.push(`phase ${manifest.phase}`);
  if (manifest.sha !== sha) mismatches.push(`sha ${String(manifest.sha).slice(0, 8)}`);
  if (!/^sha256:[0-9a-f]{64}$/.test(String(manifest.functions?.hash ?? ""))) mismatches.push("functions hash");
  if (webFingerprints) {
    for (const site of profile.hosting) {
      const entry = manifest.hosting?.[site.name];
      if (!entry) { mismatches.push(`hosting ${site.name} absent`); continue; }
      if (entry.definesFingerprint !== webFingerprints[site.name]) mismatches.push(`hosting ${site.name} defines`);
      if (!/^sha256:[0-9a-f]{64}$/.test(String(entry.artifactHash ?? ""))) mismatches.push(`hosting ${site.name} hash`);
      if (!/^[0-9a-f]{64}$/.test(String(entry.indexHash ?? ""))) mismatches.push(`hosting ${site.name} index`);
    }
  }
  if (mismatches.length) {
    return refuse("BUILD_MANIFEST_MISMATCH", `The build manifest does not describe this run: ${mismatches.join(", ")}.`);
  }
  return accept({ manifest });
}

/**
 * Parses a dotenv file as firebase-tools does for our purposes: KEY=VALUE
 * lines, comments and blank lines. Anything else is refused rather than
 * guessed (multi-line values, `export` prefixes).
 */
export function parseEnvFile(text, label) {
  const entries = {};
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) return refuse("ENV_UNPARSABLE", `${label}:${i + 1} is not a KEY=VALUE line.`);
    let value = m[2];
    const quoted = value.match(/^(["'])(.*)\1$/);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, "").trim();
    if (Object.hasOwn(entries, m[1])) return refuse("ENV_DUPLICATE_KEY", `${label} defines ${m[1]} twice.`);
    entries[m[1]] = value;
  }
  return accept({ entries });
}

/**
 * REQ-3-PROD-01 / L6 — the union of the env files firebase-tools loads for
 * the profile's project is validated against the profile's allowlist:
 * FUNCTIONS_EMULATOR forbidden everywhere, no unknown key, every allowlisted
 * key present with its exact value in the project-specific file, and the
 * generic `.env` carrying none of them (ambiguity between projects).
 *
 * `files` maps a file name (as in `profile.functionsEnvFiles`) to its text,
 * or null when absent.
 */
export function checkFunctionsEnv({ files, profile }) {
  const allowed = profile.functionsEnv;
  const union = {};
  // firebase-tools refuses to deploy when both the project-id file and the
  // alias file exist ("Can't have both dotenv files with projectId and
  // projectAlias", lib/functions/env.js) — and it does so during
  // `deploy --only functions`, AFTER the indexes were mutated. Refuse here,
  // before any mutation (architect review, MINEUR 2).
  const [, projectFile, aliasFile] = profile.functionsEnvFiles;
  const present = (name) => files?.[name] !== null && files?.[name] !== undefined;
  if (present(projectFile) && present(aliasFile)) {
    return refuse(
      "ENV_AMBIGUOUS_PROJECT_FILES",
      `functions/${projectFile} and functions/${aliasFile} both exist; firebase-tools refuses that. Keep only ${projectFile}.`
    );
  }
  for (const name of profile.functionsEnvFiles) {
    const text = files?.[name];
    if (text === null || text === undefined) continue;
    const parsed = parseEnvFile(text, `functions/${name}`);
    if (!parsed.ok) return parsed;
    for (const [key, value] of Object.entries(parsed.entries)) {
      if (FORBIDDEN_FUNCTIONS_ENV_KEYS.includes(key)) {
        return refuse("ENV_FORBIDDEN_KEY", `functions/${name} sets ${key}, which is forbidden in every deployed environment.`);
      }
      if (!Object.hasOwn(allowed, key)) {
        return refuse("ENV_KEY_NOT_ALLOWED", `functions/${name} sets ${key}, absent from the '${profile.name}' allowlist.`);
      }
      if (name === ".env") {
        return refuse("ENV_GENERIC_FILE_KEY", `functions/.env sets ${key} without a project suffix; keep project values in the project file.`);
      }
      if (value !== allowed[key]) {
        return refuse("ENV_VALUE_MISMATCH", `functions/${name} sets ${key} to a value the '${profile.name}' profile does not allow.`);
      }
      union[key] = value;
    }
  }
  for (const key of Object.keys(allowed)) {
    if (!Object.hasOwn(union, key)) {
      return refuse("ENV_REQUIRED_MISSING", `Profile '${profile.name}' requires ${key}=${allowed[key]} in functions/${projectFile} (or ${aliasFile}).`);
    }
  }
  return accept({ env: union });
}

/** True iff `text` mentions `projectId` as a whole identifier, not as a prefix. */
function mentionsProject(text, projectId) {
  const escaped = projectId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9-])${escaped}([^A-Za-z0-9-]|$)`).test(String(text));
}

/**
 * REQ-3-PROD-02 (applied to every profile) — the dart-defines of a web build,
 * checked BEFORE any mutation: the init project id is positively the
 * profile's, every init define is present, behaviour defines equal the
 * profile's exactly (SANDBOX_UX absent in prod), the emulator and legacy
 * staging defines are absent, and no other profile's project id appears.
 */
export function checkWebDefines({ defines, profile }) {
  for (const name of FORBIDDEN_WEB_DEFINES) {
    if (Object.hasOwn(defines, name)) {
      return refuse("WEB_DEFINE_FORBIDDEN", `Web build define ${name} is forbidden in a deployed build.`);
    }
  }
  for (const name of WEB_INIT_DEFINES) {
    if (typeof defines[name] !== "string" || defines[name].trim() === "") {
      return refuse("WEB_DEFINE_MISSING", `Web build define ${name} is required and has no default.`);
    }
  }
  if (defines.PHARMAPP_FIREBASE_PROJECT_ID !== profile.projectId) {
    return refuse("WEB_PROJECT_MISMATCH", `PHARMAPP_FIREBASE_PROJECT_ID must be '${profile.projectId}' for profile '${profile.name}'.`);
  }
  const allowedNames = new Set([...WEB_INIT_DEFINES, ...Object.keys(profile.webBehaviourDefines)]);
  for (const name of Object.keys(defines)) {
    if (!allowedNames.has(name)) {
      return refuse("WEB_DEFINE_NOT_ALLOWED", `Web build define ${name} is not allowed for profile '${profile.name}'.`);
    }
  }
  for (const [name, value] of Object.entries(profile.webBehaviourDefines)) {
    if (defines[name] !== value) {
      return refuse("WEB_DEFINE_MISMATCH", `Profile '${profile.name}' requires ${name}=${value}.`);
    }
  }
  // Foreign identifiers: the other profiles' project ids AND Hosting site ids
  // (e.g. `app-mediexchange`, `mediexchange-76872`), which the project-id
  // token alone does not catch (architect review, MINEUR 4).
  const others = Object.values(PROFILES)
    .filter((p) => p.projectId !== profile.projectId)
    .flatMap((p) => [p.projectId, ...p.hosting.map((site) => site.site)]);
  for (const [name, value] of Object.entries(defines)) {
    if (others.some((id) => mentionsProject(value, id))) {
      return refuse("WEB_FOREIGN_PROJECT", `Web build define ${name} names another profile's project.`);
    }
  }
  return accept();
}

/** Trigger family of a Functions endpoint, from the CLI or `__endpoint` shape. */
export function triggerKind(endpoint) {
  for (const kind of ["httpsTrigger", "callableTrigger", "eventTrigger", "scheduleTrigger",
    "taskQueueTrigger", "blockingTrigger"]) {
    if (endpoint && Object.hasOwn(endpoint, kind)) return kind;
  }
  return null;
}

function remoteName(row) {
  const raw = row?.id ?? row?.name;
  return typeof raw === "string" ? raw.split("/").at(-1) : null;
}

/**
 * REQ-3-DEL-01 — remote Functions absent from the expected set. Any name
 * outside `profile.allowedDeletions` refuses the whole phase before any
 * mutation; otherwise the returned list is deleted one at a time.
 */
export function checkDeletionPlan({ response, expectedNames, profile }) {
  const rows = Array.isArray(response?.result) ? response.result : null;
  if (!rows || !Array.isArray(expectedNames) || expectedNames.length === 0) {
    return refuse("FUNCTIONS_REMOTE_UNREADABLE", "The remote Functions inventory is unreadable.");
  }
  const names = rows.map(remoteName);
  if (names.some((n) => n === null)) {
    return refuse("FUNCTIONS_REMOTE_UNREADABLE", "A remote Function has no readable name.");
  }
  const expected = new Set(expectedNames);
  const extra = [...new Set(names.filter((n) => !expected.has(n)))].sort();
  const unexpected = extra.filter((n) => !profile.allowedDeletions.includes(n));
  if (unexpected.length) {
    return refuse(
      "UNEXPECTED_REMOTE_FUNCTION",
      `${profile.projectId} runs ${unexpected.length} Function(s) absent from this commit and not ` +
        `listed in allowedDeletions: ${unexpected.join(", ")}. Nothing was mutated.`
    );
  }
  return accept({ deletions: extra });
}

/**
 * REQ-3-DEL-02 — an expected Function that exists remotely under another
 * platform, region or trigger family cannot be updated in place: firebase-tools
 * would skip or prompt. Refused before any mutation.
 *
 * `localEndpoints` maps each expected name to `{ platform, region, kind }`,
 * read from the compiled code's `__endpoint` metadata.
 */
export function checkMigrationSafety({ response, localEndpoints, profile }) {
  const rows = Array.isArray(response?.result) ? response.result : null;
  if (!rows || !localEndpoints || typeof localEndpoints !== "object") {
    return refuse("FUNCTIONS_REMOTE_UNREADABLE", "The remote Functions inventory or local endpoints are unreadable.");
  }
  const unsafe = [];
  for (const row of rows) {
    const name = remoteName(row);
    const local = name ? localEndpoints[name] : undefined;
    if (!local) continue; // not expected: DEL-01's business
    const remoteRegion = row?.region;
    const reasons = [];
    if (row?.platform !== local.platform) reasons.push(`platform ${row?.platform} → ${local.platform}`);
    if (remoteRegion !== local.region || local.region !== profile.region) reasons.push(`region ${remoteRegion} → ${local.region}`);
    if (triggerKind(row) !== local.kind) reasons.push(`trigger ${triggerKind(row)} → ${local.kind}`);
    if (reasons.length) unsafe.push(`${name} (${reasons.join("; ")})`);
  }
  if (unsafe.length) {
    return refuse("UNSAFE_MIGRATION_REQUIRED", `In-place update impossible for: ${unsafe.join(", ")}. Nothing was mutated.`);
  }
  return accept();
}

/**
 * The worktree must be spotless: modified, staged AND untracked files all
 * block. Ignored files do not, which is what makes `node_modules`, the
 * compiled `functions/lib` and the Flutter build output acceptable.
 *
 * There is deliberately no `--allow-dirty`: an escape hatch on a deployment
 * gate becomes the normal path within a week.
 */
export function checkWorktreeClean(porcelain) {
  const lines = (porcelain ?? "")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return accept();
  return refuse(
    "WORKTREE_DIRTY",
    `The worktree has ${lines.length} uncommitted change(s). Deploy from a ` +
      `clean checkout so the deployed SHA fully describes what was shipped:\n` +
      lines.map((l) => "    " + l).join("\n")
  );
}

/**
 * A detached HEAD has no branch, so there is nothing to compare against the
 * server and nothing a reviewer can pull. Refused by name rather than left
 * to fail later as a confusing "branch HEAD does not exist on the remote".
 */
export function checkHeadAttached(branch) {
  if (!branch) return refuse("HEAD_UNRESOLVED", "Could not determine the current branch.");
  if (branch === "HEAD") {
    return refuse(
      "HEAD_DETACHED",
      "HEAD is detached. Deploy from a branch: a detached commit cannot be " +
        "compared to a remote ref, and nobody can check out what shipped."
    );
  }
  return accept({ branch });
}

/**
 * `origin` must exist. Everything downstream queries it by name, and a repo
 * whose remote is called something else would otherwise fail with an opaque
 * git error instead of a stated refusal.
 */
export function checkOriginConfigured(remoteNames) {
  const names = (remoteNames ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!names.includes("origin")) {
    return refuse(
      "ORIGIN_MISSING",
      `No remote named 'origin' (found: ${names.join(", ") || "none"}). ` +
        `This gate proves provenance against origin specifically.`
    );
  }
  return accept({ remotes: names });
}

/** Firebase must package the directory this repository actually builds. */
export function checkFunctionsSource(firebaseConfig) {
  const source = firebaseConfig?.functions?.source;
  if (source !== "functions") {
    return refuse(
      "FUNCTIONS_SOURCE_UNEXPECTED",
      `firebase.json functions.source is ${JSON.stringify(source)}; this gate ` +
        `only vouches for 'functions'. Every other check — predeploy, ignore, ` +
        `artefact verification — is written against that directory.`
    );
  }
  return accept({ source });
}

/**
 * `main` is what Cloud Functions loads. If it stops pointing at the compiled
 * entry point, the upload can be perfectly built and still expose nothing.
 */
export function checkFunctionsMain(functionsPackageJson) {
  const main = functionsPackageJson?.main;
  if (main !== "lib/index.js") {
    return refuse(
      "FUNCTIONS_MAIN_UNEXPECTED",
      `functions/package.json main is ${JSON.stringify(main)}, expected ` +
        `"lib/index.js". That field decides which file Cloud Functions loads; ` +
        `the artefact verification checks lib/index.js and would be vouching ` +
        `for a file nobody runs.`
    );
  }
  return accept({ main });
}

/**
 * Turns a parse failure into a refusal like any other.
 *
 * A raw `SyntaxError` escaping the gate would bypass the refusal format
 * entirely: no code, no guidance, and an exit path that skips lock cleanup.
 */
export function parseJsonOrRefuse(text, label) {
  if (typeof text !== "string") {
    return refuse("JSON_UNREADABLE", `${label} could not be read.`);
  }
  try {
    return accept({ value: JSON.parse(text) });
  } catch (e) {
    return refuse("JSON_INVALID", `${label} is not valid JSON: ${e.message}`);
  }
}

/**
 * The commit must exist ON THE SERVER.
 *
 * `remoteSha` must come from `git ls-remote`, never from the local
 * `origin/<branch>` ref: that ref is a cached snapshot and can be
 * arbitrarily old, so comparing against it proves the commit was pushed at
 * some point in the past, not that it is there now.
 */
export function checkCommitPushed({ localSha, remoteSha, branch, source }) {
  if (!localSha) return refuse("SHA_UNKNOWN", "Could not resolve HEAD.");
  if (source !== "ls-remote") {
    return refuse(
      "REMOTE_NOT_QUERIED",
      "The remote SHA was not obtained from the server. A cached ref cannot " +
        "prove the commit is pushed."
    );
  }
  if (!remoteSha) {
    return refuse(
      "REMOTE_MISSING",
      `Branch '${branch}' does not exist on the remote. Push it first: a ` +
        `deployment must be reconstructible without this machine.`
    );
  }
  if (localSha !== remoteSha) {
    return refuse(
      "COMMIT_NOT_PUSHED",
      `HEAD (${localSha.slice(0, 8)}) differs from the server's ` +
        `${branch} (${remoteSha.slice(0, 8)}). Push before deploying.`
    );
  }
  return accept({ sha: localSha, branch });
}

/**
 * Firebase archives `functions/` from disk using `functions.ignore`
 * (defaulting to node_modules and .git) and never reads `.gitignore`. That
 * is why untracking `functions/lib` is safe — and what would silently break
 * if a pattern excluding the compiled output were added, since `main` points
 * at `lib/index.js` and the upload would carry no code.
 */
/**
 * Reproduces Firebase's basename glob match for one pattern (minimatch
 * matchBase over the bounded allowlist), so the gate can assert that no
 * configured pattern would drop the compiled output.
 */
function ignoreMatchesBasename(glob, basename) {
  const rx =
    "^" +
    String(glob)
      .split("")
      .map((ch) =>
        ch === "*" ? "[^/]*" : ch === "?" ? "[^/]" : /[.+^${}()|[\]\\]/.test(ch) ? "\\" + ch : ch
      )
      .join("") +
    "$";
  return new RegExp(rx).test(basename);
}

export function checkFunctionsIgnore(firebaseConfig) {
  const ignore = firebaseConfig?.functions?.ignore;
  // An explicit list is now MANDATORY: the default (node_modules, .git only)
  // does not exclude emulator debug logs, so a Rules-then-hash preflight
  // captured a non-deterministic firestore-debug.log and the hash stopped
  // being reproducible. The configuration must state the exclusion.
  if (ignore === undefined) {
    return refuse(
      "FUNCTIONS_IGNORE_MISSING",
      `firebase.json functions.ignore is absent. It must be explicit and include ` +
        `${REQUIRED_FUNCTIONS_IGNORE.join(", ")} — the default list omits *-debug.log, ` +
        `which makes the artefact hash non-reproducible.`
    );
  }
  if (!Array.isArray(ignore)) {
    return refuse("FUNCTIONS_IGNORE_INVALID", "firebase.json functions.ignore must be an array.");
  }
  const patterns = ignore.map((p) => String(p));

  const dupes = patterns.filter((p, i) => patterns.indexOf(p) !== i);
  if (dupes.length) {
    return refuse(
      "FUNCTIONS_IGNORE_DUPLICATE",
      `functions.ignore contains duplicate pattern(s): ${[...new Set(dupes)].join(", ")}.`
    );
  }

  const absent = REQUIRED_FUNCTIONS_IGNORE.filter((m) => !patterns.includes(m));
  if (absent.length) {
    return refuse(
      "FUNCTIONS_IGNORE_INCOMPLETE",
      `A custom functions.ignore replaces the default list, so it must still ` +
        `exclude ${absent.join(" and ")}. Missing node_modules/.git ships the git ` +
        `history; missing *-debug.log makes the artefact hash non-reproducible.`
    );
  }

  const unvetted = patterns.filter((p) => !ALLOWED_FUNCTIONS_IGNORE.includes(p));
  if (unvetted.length) {
    return refuse(
      "FUNCTIONS_IGNORE_UNRECOGNISED",
      `functions.ignore contains pattern(s) this gate cannot prove safe: ` +
        `${unvetted.join(", ")}.\n` +
        `Firebase matches these as globs, so a broad pattern excludes ` +
        `lib/index.js without mentioning it. Allowed: ` +
        `${ALLOWED_FUNCTIONS_IGNORE.join(", ")}.`
    );
  }

  // Defence in depth: even an allowlisted pattern must not, in fact, match the
  // compiled output that `main` points at.
  const excludesLib = patterns.filter(
    (p) => ignoreMatchesBasename(p, "lib") || ignoreMatchesBasename(p, "index.js")
  );
  if (excludesLib.length) {
    return refuse(
      "FUNCTIONS_IGNORE_EXCLUDES_LIB",
      `functions.ignore pattern(s) ${excludesLib.join(", ")} would exclude the ` +
        `compiled output (lib/), leaving the upload with no code.`
    );
  }
  return accept({ ignore });
}

/** `predeploy` must be exactly the build-then-verify pair, in that order. */
export function checkPredeployHook(firebaseConfig) {
  const hooks = firebaseConfig?.functions?.predeploy;
  if (!Array.isArray(hooks) || hooks.length === 0) {
    return refuse(
      "PREDEPLOY_MISSING",
      "firebase.json functions.predeploy must build and verify before packaging."
    );
  }
  const normalised = hooks.map((h) => String(h).trim().replace(/\s+/g, " "));
  const expected = [...REQUIRED_PREDEPLOY];
  const same =
    normalised.length === expected.length && normalised.every((h, i) => h === expected[i]);
  if (!same) {
    return refuse(
      "PREDEPLOY_MISMATCH",
      `functions.predeploy must be exactly, in order:\n` +
        expected.map((e) => "    " + e).join("\n") +
        `\n  found:\n` +
        normalised.map((e) => "    " + e).join("\n")
    );
  }
  return accept({ hooks: normalised });
}

/**
 * A local manifest is a CACHE, never a proof.
 *
 * `.deploy/` is gitignored and machine-local: an `expand` run in CI leaves
 * nothing another workstation can read, and a file on disk can simply be
 * written by hand. Authorising `contract` on that basis would let
 * restrictive rules ship on the strength of a text file.
 *
 * This check therefore only ever REFUSES. Until an authoritative remote
 * record exists (a staging document, a CI artefact, a release), `contract`
 * stays closed.
 */
/**
 * Turns the lock-release verdict into the run's conclusion.
 *
 * A refused release must never be swallowed. Between acquisition and release
 * the lock file can be replaced by a manual recovery or corrupted; in both
 * cases `releaseOwnLock` correctly declines to delete a file it no longer
 * owns — and a run that then printed "preflight passed" would tell the
 * operator the opposite of what happened: the gates passed, but a lock is
 * still sitting there that will block the next run.
 */
export function concludeRelease(release) {
  if (release?.ok) return accept({ released: release.released === true });
  return refuse(
    release?.code ?? "RELEASE_FAILED",
    `Every gate passed, but the deployment lock could not be released.\n` +
      `${release?.message ?? "No verdict was returned."}\n\n` +
      `This run is NOT reported as successful. The lock is still in place and ` +
      `will block the next run until someone establishes who owns it and ` +
      `clears it with \`--release-lock --confirm-uuid=…\`.`
  );
}

/**
 * Merges a failed release into an existing refusal WITHOUT displacing it.
 *
 * The original refusal is why the run stopped and is what the operator needs
 * to act on; the release failure is a second, separate fact. Overwriting the
 * first with the second would hide the actual cause behind its consequence.
 */
export function combineFailureWithRelease(original, release) {
  if (!release || release.ok) return original;
  return {
    ok: false,
    code: original.code, // the original cause keeps the verdict's identity
    message:
      `${original.message}\n\n` +
      `Additionally, the deployment lock could not be released ` +
      `(${release.code ?? "RELEASE_FAILED"}): ${release.message ?? ""}\n` +
      `It has been left in place rather than force-removed.`,
  };
}

export function checkContractPrerequisite({ phase, proof, gitSha, functionsArtifactHash, projectId }) {
  if (phase !== "contract") return accept();
  if (!proof || typeof projectId !== "string" || proof.project !== projectId || proof.phase !== "expand" ||
      proof.status !== "verified" || proof.gitSha !== gitSha ||
      proof.functionsArtifactHash !== functionsArtifactHash ||
      !/^sha256:[0-9a-f]{64}$/.test(String(proof.hostingArtifactHashes?.app ?? "")) ||
      !/^sha256:[0-9a-f]{64}$/.test(String(proof.hostingArtifactHashes?.admin ?? "")) ||
      !/^sha256:[0-9a-f]{64}$/.test(String(functionsArtifactHash ?? "")) ||
      !Array.isArray(proof.remoteFunctions) || proof.remoteFunctions.length === 0 ||
      proof.remoteFunctions.length !== proof.functionNames?.length ||
      proof.remoteFunctions.some((fn) => fn.artifactHash !== functionsArtifactHash || !fn.revision || !fn.uri) ||
      !/^sha256:[0-9a-f]{64}$/.test(String(proof.remoteHosting?.app?.artifactHash ?? "")) ||
      !/^sha256:[0-9a-f]{64}$/.test(String(proof.remoteHosting?.admin?.artifactHash ?? "")) ||
      !proof.remoteHosting?.app?.version || !proof.remoteHosting?.admin?.version ||
      !/^\.deploy[\\/]rollback-before-/.test(String(proof.rollbackSnapshot ?? "")) ||
      typeof proof.writtenAt?.toMillis !== "function" ||
      !Number.isFinite(Date.parse(proof.verifiedAt ?? ""))) {
    return refuse(
      "CONTRACT_NEEDS_REMOTE_PROOF",
      "The 'contract' phase requires a matching, verified expand proof read " +
        "from the target project's Firestore. A local .deploy/ manifest is writable by hand " +
        "and cannot authorise restrictive Rules."
    );
  }
  return accept({ gitSha, functionsArtifactHash });
}

/** Fail closed when the remote Functions inventory is incomplete or malformed. */
export function checkRemoteFunctions({ response, expectedNames, profile }) {
  const rows = Array.isArray(response?.result) ? response.result : null;
  if (!rows || !Array.isArray(expectedNames) || expectedNames.length === 0) {
    return refuse("FUNCTIONS_REMOTE_UNREADABLE", "The remote Functions inventory is unreadable.");
  }
  const actual = new Set(rows.map((row) => {
    const raw = row?.id ?? row?.name;
    if (row?.region !== profile.region || row?.runtime !== profile.runtime ||
        row?.platform !== "gcfv2" || row?.state !== "ACTIVE") return null;
    return typeof raw === "string" ? raw.split("/").at(-1) : null;
  }).filter(Boolean));
  const missing = expectedNames.filter((name) => !actual.has(name));
  if (missing.length) {
    return refuse("FUNCTIONS_REMOTE_MISSING", `${profile.projectId} is missing ${missing.length} expected Function(s): ${missing.join(", ")}.`);
  }
  return accept({ observed: actual.size, expected: expectedNames.length });
}

/** Ensure each web build uses configuration issued by the profile's project. */
export function checkWebSdkConfig({ response, apiKey, appId, senderId, projectId }) {
  const file = response?.result?.fileContents;
  if (typeof file !== "string") {
    return refuse("WEB_SDK_CONFIG_UNREADABLE", "Firebase Web SDK configuration is unreadable.");
  }
  let config;
  try {
    const first = file.indexOf("{");
    const last = file.lastIndexOf("}");
    config = JSON.parse(file.slice(first, last + 1));
  } catch {
    return refuse("WEB_SDK_CONFIG_UNREADABLE", "Firebase Web SDK configuration is not JSON.");
  }
  if (typeof projectId !== "string" || config.projectId !== projectId || config.apiKey !== apiKey ||
      config.appId !== appId || String(config.messagingSenderId) !== String(senderId)) {
    return refuse("WEB_SDK_CONFIG_MISMATCH", "Web build configuration does not match the Firebase app registered on the target project.");
  }
  return accept();
}

export function checkHostingTargets(rc, config, profile) {
  const targets = rc?.targets?.[profile.projectId]?.hosting;
  const hosted = config?.hosting;
  const sites = profile.hosting;
  if (!Array.isArray(hosted) || hosted.length !== sites.length ||
      sites.some((site, i) => hosted[i]?.target !== site.name || hosted[i]?.public !== `${site.dir}/build/web` ||
        JSON.stringify(targets?.[site.name]) !== JSON.stringify([site.site]))) {
    return refuse("HOSTING_TARGET_MISMATCH", `Hosting target mappings or build directories for ${profile.projectId} differ from the reviewed profile.`);
  }
  return accept();
}

export function checkContractRecord({ proof, gitSha, rulesHash, projectId }) {
  const rulesetPrefix = `projects/${projectId}/rulesets/`;
  const ruleset = String(proof?.contract?.ruleset ?? "");
  if (typeof projectId !== "string" ||
      proof?.contract?.gitSha !== gitSha || proof?.contract?.rulesHash !== rulesHash ||
      !ruleset.startsWith(rulesetPrefix) || !/^[^/]+$/.test(ruleset.slice(rulesetPrefix.length)) ||
      !/^sha256:[0-9a-f]{64}$/.test(String(rulesHash ?? "")) ||
      !Number.isFinite(Date.parse(proof?.contract?.verifiedAt ?? ""))) {
    return refuse("RULES_CONTRACT_UNVERIFIED", "No matching remote record confirms that the Rules were deployed for this commit.");
  }
  return accept();
}

/** Manual demo IDs are evidence only when Firestore confirms both fresh, settled flows. */
export function checkDemoRecette({ receipt, verifiedAt, saleProposal, saleDelivery, saleLedger,
  exchangeProposal, exchangeDelivery, exchangeLedger }) {
  const ids = [receipt?.saleProposalId, receipt?.exchangeProposalId];
  if (ids.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{4,}$/.test(id)) || ids[0] === ids[1]) {
    return refuse("DEMO_RECETTE_MISSING", "Contract requires distinct sale and exchange proposal IDs in the local demo receipt.");
  }
  const millis = (value) => value?.toMillis?.() ??
    (value instanceof Date ? value.getTime() :
      (typeof value === "string" ? Date.parse(value) : NaN));
  const started = millis(verifiedAt);
  const fresh = (proposal, delivery) => Number.isFinite(started) &&
    [proposal?.createdAt, delivery?.createdAt, proposal?.completedAt, delivery?.completedAt]
      .every((value) => Number.isFinite(millis(value)) && millis(value) >= started);
  const linked = (proposal, delivery, proposalId) =>
    proposal?.status === "completed" && delivery?.status === "delivered" &&
    typeof proposal?.deliveryId === "string" && proposal.deliveryId === delivery?.id &&
    delivery?.proposalId === proposalId &&
    typeof delivery?.courierId === "string" && delivery.courierId.length > 3 &&
    proposal?.currencyCode === "GHS" && delivery?.currency === "GHS" &&
    fresh(proposal, delivery);
  const major = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
  const cents = (value) => major(value) ? Math.round(value * 100) : NaN;
  const entries = (rows, type) => Array.isArray(rows) ? rows.filter((row) => row?.type === type) : [];
  const courierPayment = (rows, delivery, proposalId, requireProposalId) => {
    const paid = entries(rows, "courier_payment");
    return paid.length === 1 && paid[0].userId === delivery?.courierId &&
      paid[0].deliveryId === delivery?.id && paid[0].currency === "GHS" &&
      (!requireProposalId || paid[0].proposalId === proposalId) &&
      major(paid[0].amount) && paid[0].amount > 0 &&
      cents(paid[0].amount) === cents(delivery?.courierFee) ? paid[0] : null;
  };
  if (!linked(saleProposal, saleDelivery, ids[0]) || saleProposal?.details?.type !== "purchase") {
    return refuse("SALE_RECETTE_INCOMPLETE", "Sale must be created and completed after expand, linked to its GHS delivery and courier.");
  }
  const salePayment = entries(saleLedger, "exchange_delivery_payment");
  if (!courierPayment(saleLedger, saleDelivery, ids[0], false) || salePayment.length !== 1 ||
      salePayment[0].deliveryId !== saleDelivery.id || salePayment[0].proposalId !== ids[0] ||
      salePayment[0].currency !== "GHS" || !major(salePayment[0].totalAmount) ||
      salePayment[0].totalAmount <= 0 ||
      cents(salePayment[0].totalAmount) !== cents(saleProposal.details?.totalPrice)) {
    return refuse("SALE_LEDGER_INCOMPLETE", "Sale medicine payment or courier payment is missing, duplicated, or inconsistent in GHS.");
  }
  if (!linked(exchangeProposal, exchangeDelivery, ids[1]) || exchangeProposal?.details?.type !== "exchange" ||
      exchangeDelivery?.stockTransit?.version !== 1 ||
      exchangeDelivery?.stockTransit?.outbound?.state !== "received_pending" ||
      exchangeDelivery?.stockTransit?.return?.state !== "received_pending" ||
      exchangeDelivery?.sandboxJourney?.outboundPhase !== "delivered" ||
      exchangeDelivery?.sandboxJourney?.returnPhase !== "return_delivered" ||
      exchangeDelivery?.sandboxJourney?.updatedBy !== exchangeDelivery.courierId ||
      !Number.isFinite(millis(exchangeDelivery?.sandboxJourney?.updatedAt)) ||
      millis(exchangeDelivery?.sandboxJourney?.updatedAt) < started) {
    return refuse("EXCHANGE_RECETTE_INCOMPLETE", "Exchange must have a courier and two physical receipts after expand.");
  }
  const exchangePaid = courierPayment(exchangeLedger, exchangeDelivery, ids[1], true);
  const fees = entries(exchangeLedger, "courier_fee");
  const expectedParties = [exchangeProposal?.fromPharmacyId, exchangeProposal?.toPharmacyId].sort();
  if (!exchangePaid || exchangePaid.currencyCode !== "GHS" ||
      !Number.isInteger(exchangePaid.amountMinor) || exchangePaid.amountMinor !== cents(exchangePaid.amount) ||
      fees.length !== 2 ||
      JSON.stringify(fees.map((fee) => fee.userId).sort()) !== JSON.stringify(expectedParties) ||
      fees.some((fee) => fee.currency !== "GHS" || fee.currencyCode !== "GHS" ||
        fee.from !== "held" || fee.deliveryId !== exchangeDelivery.id || fee.proposalId !== ids[1] ||
        fee.courierId !== exchangeDelivery.courierId || !major(fee.amount) ||
        !Number.isInteger(fee.amountMinor) || fee.amountMinor !== cents(fee.amount)) ||
      fees.reduce((total, fee) => total + fee.amountMinor, 0) !== exchangePaid.amountMinor) {
    return refuse("EXCHANGE_LEDGER_INCOMPLETE", "Exchange courier fee holds and payment do not balance in GHS.");
  }
  return accept({ saleProposalId: ids[0], exchangeProposalId: ids[1] });
}

/**
 * Concurrency is fail-closed: the presence of a lock refuses, full stop.
 *
 * This is the EARLY check, so a contended run fails before doing any work.
 * It is not the mutual-exclusion mechanism — that is `acquireLock`'s
 * exclusive create in deployLock.mjs, which is what actually settles a race.
 *
 * No automatic staleness window. A legitimate deployment can exceed any
 * threshold we would pick, and letting a second run proceed on a timer is
 * how two deployments interleave Functions and Rules. A crashed run is
 * cleared deliberately, by an operator who has seen who owned it.
 */
export function checkNoConcurrentRun(lock, nowMs) {
  if (lock === null || lock === undefined) return accept();
  const malformed =
    typeof lock !== "object" ||
    !lock.pid ||
    !lock.phase ||
    !Number.isFinite(Number(lock.startedAtMs));
  if (malformed) {
    return refuse(
      "LOCK_MALFORMED",
      "A deployment lock exists but cannot be read. Refusing rather than " +
        "assuming it is abandoned. Inspect and clear it with " +
        "`npm run deploy -- --release-lock`."
    );
  }
  const ageS = Math.round((nowMs - Number(lock.startedAtMs)) / 1000);
  return refuse(
    "DEPLOY_IN_PROGRESS",
    `A deployment is in progress: phase '${lock.phase}', pid ${lock.pid}, ` +
      `owner ${lock.owner ?? "unknown"}, started ${ageS}s ago.\n` +
      `If that run is dead, release it explicitly with ` +
      `\`npm run deploy -- --release-lock\`.`
  );
}

/**
 * A phase may only run when the tools it actually uses are present.
 *
 * `preflight` needs `firebase` and `java` because the Firestore Rules suite
 * runs inside its pipeline and boots the emulator. It does NOT need Flutter:
 * nothing in preflight builds Hosting, so requiring — or even probing — it
 * would fail machines that can legitimately run this phase.
 */
/**
 * Tools each phase needs BEFORE any installation has run.
 *
 * Firebase is deliberately absent: it lives in `functions/node_modules` and
 * therefore does not exist until `npm ci` has run. Demanding it at bootstrap
 * would reject a perfectly good checkout for the sole crime of not having
 * installed yet. It is checked at its own moment — see
 * `checkFirebaseRuntime` — once the install gate has passed.
 */
export const PHASE_REQUIRED_TOOLS = Object.freeze({
  preflight: ["node", "npm", "java"],
  // Every phase repeats the Rules emulator gate. Expand also builds both web
  // targets before any remote mutation.
  expand: ["node", "npm", "java", "flutter"],
  // L5: staging only (profile phases).
  recette: ["node", "npm", "java"],
  contract: ["node", "npm", "java"],
  verify: ["node", "npm", "java"],
});

/**
 * Phases whose Firebase CLI must come from the repository's own lockfile,
 * verified AFTER installation.
 *
 * `REQ-C-FB-01` — SATISFIED. `preflight` was exempt only while the pipeline
 * ran neither `npm ci` nor the Rules suite. It now installs `tools/deploy` and
 * drives the Firestore emulator through this very CLI, so an absent CLI is no
 * longer a harmless gap: it would mean the Rules gate never ran, while the
 * phase still reported success.
 */
export const PHASE_REQUIRED_FIREBASE = Object.freeze([
  "preflight",
  "expand",
  "recette",
  "contract",
  "verify",
]);

/**
 * The CLI on disk must be the version the lockfile pins.
 *
 * Resolution proves a CLI exists in the right place; it does not prove it is
 * the reviewed one. `node_modules` can be edited, partially installed, or left
 * over from a previous branch — and a Rules suite passing under a different
 * Firebase version proves nothing about the version that will deploy.
 */
export function checkFirebaseCliVersion({ declaredVersion, lockedVersion, installedVersion }) {
  // 1. The declaration must be an exact version, not a range: a caret would
  //    let two machines resolve different CLIs from the same commit.
  if (!declaredVersion || !/^\d+\.\d+\.\d+$/.test(String(declaredVersion))) {
    return refuse(
      "FIREBASE_CLI_UNPINNED",
      `tools/deploy/package.json declares firebase-tools as ` +
        `${JSON.stringify(declaredVersion ?? null)}; an exact version is required.`
    );
  }
  // 2. The lockfile is what `npm ci` actually installs. A package.json that
  //    disagrees with it means the two commands would produce different trees.
  if (!lockedVersion) {
    return refuse(
      "FIREBASE_CLI_LOCK_UNREADABLE",
      "tools/deploy/package-lock.json records no firebase-tools entry, so " +
        "nothing pins what `npm ci` would install."
    );
  }
  if (lockedVersion !== declaredVersion) {
    return refuse(
      "FIREBASE_CLI_LOCK_MISMATCH",
      `tools/deploy/package.json pins ${declaredVersion} but its lockfile ` +
        `records ${lockedVersion}. Regenerate the lockfile: \`npm ci\` installs ` +
        `the lockfile's version, so the declaration would be a comment.`
    );
  }
  // 3. What is on disk is what will actually run. `npm ci` normally refuses an
  //    inconsistency, but a gate must prove what it announces rather than
  //    trust another tool to have been run.
  if (!installedVersion) {
    return refuse(
      "FIREBASE_CLI_UNREADABLE",
      "The installed firebase-tools declares no version, so it cannot be " +
        "matched against the lockfile."
    );
  }
  if (installedVersion !== lockedVersion) {
    return refuse(
      "FIREBASE_CLI_VERSION_MISMATCH",
      `The installed Firebase CLI is ${installedVersion} but tools/deploy pins ` +
        `${lockedVersion}. Refusing rather than vouching for a run made with a ` +
        `CLI nobody reviewed. Reinstall with \`npm ci --prefix tools/deploy\`.`
    );
  }
  return accept({ version: installedVersion });
}

/**
 * REQ-B-EXEC-02 — the Firebase CLI a phase will use must be the locked, local
 * one. A globally installed CLI is invisible to the lockfile, so two machines
 * could deploy the same commit through different Firebase versions and
 * neither could tell.
 */
export function checkFirebaseRuntime(phase, resolution) {
  if (!PHASE_REQUIRED_FIREBASE.includes(phase)) return accept({ required: false });
  if (!resolution?.ok) {
    return refuse(
      resolution?.code ?? "FIREBASE_CLI_NOT_LOCAL",
      `Phase '${phase}' deploys through the Firebase CLI, which must come from ` +
        `tools/deploy's locked dependencies.\n${resolution?.message ?? ""}`.trim()
    );
  }
  return accept({ required: true, version: resolution.version ?? null });
}

/**
 * The deploy stage neither tests nor builds: no emulator (Java), no Flutter.
 * It needs Node and npm to install, run the CLI and its predeploy hook.
 */
export const DEPLOY_STAGE_REQUIRED_TOOLS = Object.freeze(["node", "npm"]);

export function checkRequiredTools(phase, available, stage = null) {
  const required = stage === "deploy" ? DEPLOY_STAGE_REQUIRED_TOOLS : PHASE_REQUIRED_TOOLS[phase] ?? [];
  const missing = required.filter((t) => !available?.[t]);
  if (missing.length) {
    return refuse(
      "TOOL_MISSING",
      `Phase '${phase}' requires ${missing.join(", ")}, which ${
        missing.length > 1 ? "are" : "is"
      } not available. Recording "not found" in a manifest is not enough — ` +
        `the phase cannot do its job.`
    );
  }
  return accept({ required });
}

/**
 * Reduces a `--version` banner to a bare semver.
 *
 * Version output is arbitrary text from a subprocess; storing it verbatim
 * would let anything travel into the manifest. Only a recognisable version
 * number survives; anything else becomes null.
 */
export function normaliseToolVersion(raw, tool) {
  if (typeof raw !== "string") return null;
  const SEMVER = /\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.\-]+)?/;

  // Flutter announces itself; take the version it names, not the first
  // number in a banner that also mentions Dart and a framework revision.
  if (tool === "flutter") {
    const m = raw.match(new RegExp(String.raw`Flutter\s+(${SEMVER.source})`));
    return m ? m[1] : null;
  }

  // npm and firebase print their version on a line of its own. Taking the
  // first semver anywhere would read "Update available 13.0.0 -> 15.18.0"
  // as 13.0.0 and record a version that is not the one installed.
  for (const line of raw.split("\n").map((l) => l.trim())) {
    const m = line.match(new RegExp(`^v?(${SEMVER.source})$`));
    if (m) return m[1];
  }
  return null;
}

/**
 * Builds the manifest. Fields are fixed here and `toolVersions` is
 * normalised to bare semvers, so a caller cannot smuggle arbitrary text —
 * and therefore a secret — into a written file.
 *
 * `authoritative: false` is recorded in the document itself: this is a local
 * cache, and nothing downstream may treat it as evidence.
 */
/**
 * The final anti-drift check: nothing about the repository moved between the
 * initial validation and the end of the run.
 *
 * The initial gates prove the commit was clean and pushed when preflight
 * STARTED. Everything since — installs, a build, four test suites, the Rules
 * emulator — could have raced a concurrent commit, a branch switch, a stray
 * editor save, or a force-push on the server. Re-checking closes that window.
 *
 * Fail-closed throughout: a null field means a git command failed or its
 * output was unreadable, and an unverifiable state must refuse, never pass.
 * The remote SHA must come from a FRESH `git ls-remote`, never the cached
 * `origin/<branch>` ref, for the same reason the initial check did.
 */
export function checkNoGitDrift({
  initialSha,
  initialBranch,
  initialRemoteSha,
  finalStatus,
  finalSha,
  finalBranch,
  finalRemoteSha,
  finalRemoteSource,
}) {
  // Any unreadable final observation is a refusal, not a pass.
  if (finalStatus === null || finalStatus === undefined) {
    return refuse("GIT_DRIFT_UNREADABLE", "The final `git status` could not be read; refusing fail-closed.");
  }
  if (!finalSha) {
    return refuse("GIT_DRIFT_UNREADABLE", "The final HEAD could not be resolved; refusing fail-closed.");
  }
  if (!finalBranch) {
    return refuse("GIT_DRIFT_UNREADABLE", "The final branch could not be resolved; refusing fail-closed.");
  }

  const dirty = String(finalStatus)
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (dirty.length) {
    return refuse(
      "GIT_DRIFT_WORKTREE",
      `The worktree changed during preflight — ${dirty.length} entr(y/ies) that ` +
        `were not there at the start:\n` +
        dirty.map((l) => "    " + l).join("\n") +
        `\nA long-running gate wrote into the tree; the tested state no longer matches disk.`
    );
  }
  if (finalBranch === "HEAD") {
    return refuse(
      "GIT_DRIFT_DETACHED",
      "HEAD became detached during preflight; the deployed commit can no longer be named by a branch."
    );
  }
  if (finalBranch !== initialBranch) {
    return refuse(
      "GIT_DRIFT_BRANCH",
      `The branch changed during preflight: started on '${initialBranch}', now on '${finalBranch}'.`
    );
  }
  if (finalSha !== initialSha) {
    return refuse(
      "GIT_DRIFT_HEAD",
      `HEAD moved during preflight: ${String(initialSha).slice(0, 8)} → ` +
        `${String(finalSha).slice(0, 8)}. A commit landed while the gates ran, ` +
        `so what was tested is not what HEAD now points at.`
    );
  }
  // The remote must be re-queried from the server. A cached ref would let a
  // force-push during the run go unnoticed.
  if (finalRemoteSource !== "ls-remote") {
    return refuse(
      "GIT_DRIFT_REMOTE_NOT_QUERIED",
      "The final remote SHA was not re-queried from the server; a cached ref cannot detect a force-push."
    );
  }
  if (!finalRemoteSha) {
    return refuse(
      "GIT_DRIFT_REMOTE_MISSING",
      "The branch no longer resolves on the remote; it was moved or deleted during preflight."
    );
  }
  if (finalRemoteSha !== initialRemoteSha) {
    return refuse(
      "GIT_DRIFT_REMOTE_MOVED",
      `The remote ref moved during preflight: ${String(initialRemoteSha).slice(0, 8)} → ` +
        `${String(finalRemoteSha).slice(0, 8)}. Someone pushed over the branch; the ` +
        `commit this run validated is no longer what the server holds.`
    );
  }
  return accept({ sha: finalSha, branch: finalBranch });
}

/**
 * CI mode (deploy.yml): the job checks out the dispatched SHA, so HEAD is
 * detached and there is no branch to compare with the server. What must hold
 * is that HEAD is exactly the SHA the operator dispatched (REQ-3-PROMO-06).
 * Ancestry against `main` is the `gate` job's business (REQ-3-PROMO-07).
 */
export function checkCiCheckout({ headSha, expectedSha }) {
  if (!/^[0-9a-f]{40}$/.test(String(expectedSha ?? ""))) {
    return refuse("DEPLOY_SHA_INVALID", "PHARMAPP_DEPLOY_SHA must be a full 40-character lowercase commit SHA.");
  }
  if (headSha !== expectedSha) {
    return refuse("DEPLOY_SHA_MISMATCH", `The checkout is ${String(headSha).slice(0, 8)}, not the dispatched ${expectedSha.slice(0, 8)}.`);
  }
  return accept({ sha: headSha });
}

/** CI counterpart of checkNoGitDrift: same SHA, still clean. */
export function checkNoCiDrift({ initialSha, finalStatus, finalSha }) {
  if (String(finalStatus ?? "").trim() !== "") {
    return refuse("GIT_DRIFT_DIRTY", "The checkout was modified during the run.");
  }
  if (finalSha !== initialSha) {
    return refuse("GIT_DRIFT_HEAD_MOVED", `HEAD moved during the run: ${String(initialSha).slice(0, 8)} → ${String(finalSha).slice(0, 8)}.`);
  }
  return accept({ sha: finalSha });
}

export function buildManifest({
  projectId,
  phase,
  gitSha,
  branch,
  functionsArtifactHash = null,
  hostingArtifactHash = null,
  functionsVerified = false,
  hostingVerified = false,
  toolVersions = {},
  timestamp,
}) {
  const versions = {};
  for (const tool of ["node", "npm", "firebase", "flutter"]) {
    versions[tool] = normaliseToolVersion(toolVersions?.[tool], tool);
  }
  return {
    project: projectId,
    authoritative: false,
    phase,
    gitSha,
    branch,
    functionsArtifactHash,
    hostingArtifactHash,
    functionsVerified,
    hostingVerified,
    toolVersions: versions,
    timestamp,
  };
}

/** Anything resembling a credential must never reach a log or a manifest. */
/**
 * REQ-3-GHA-08: the recette passwords (environment secrets) have no
 * recognisable shape, so they are redacted by value.
 */
export function recettePasswords(env) {
  return Object.entries(env ?? {})
    .filter(([k, v]) => /^PHARMAPP_RECETTE_[A-Z]+_PASSWORD$/.test(k) && typeof v === "string" && v.length >= 6)
    .map(([, v]) => v);
}

export function redactSecrets(text, literals = []) {
  if (typeof text !== "string") return text;
  for (const value of literals) text = text.split(value).join("[REDACTED_PASSWORD]");
  return text
    .replace(/AIza[0-9A-Za-z_\-]{20,}/g, "[REDACTED_API_KEY]")
    // REQ-3-GHA-08: Google OAuth access tokens and JWTs (OIDC, STS).
    .replace(/ya29\.[0-9A-Za-z_\-.]{10,}/g, "[REDACTED_ACCESS_TOKEN]")
    .replace(/\beyJ[0-9A-Za-z_\-]{8,}\.[0-9A-Za-z_\-]{8,}\.[0-9A-Za-z_\-]{8,}/g, "[REDACTED_JWT]")
    .replace(/\b\d{10,}:[A-Za-z0-9_\-]{20,}\b/g, "[REDACTED_APP_ID]")
    .replace(/(--dart-define=[A-Z_]*(?:KEY|SECRET|TOKEN|ID)=)\S+/g, "$1[REDACTED]")
    .replace(/("?(?:apiKey|appId|messagingSenderId)"?\s*[:=]\s*)"[^"]+"/gi, '$1"[REDACTED]"');
}
