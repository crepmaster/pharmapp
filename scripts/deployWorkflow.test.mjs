/**
 * L3 — structure of .github/workflows/deploy.yml (step-3 contract §3.1 L3,
 * REQ-3-GHA-01/02/03/04/07/09/10, REQ-3-PROMO-07), and REQ-3-CI-01 (v3.3):
 * parity of ci.yml's deploy-build job with deploy.yml's build job.
 *
 * The repository has no YAML parser among its dependencies and this test adds
 * none: it reads the file by indentation, which is enough for a workflow
 * written in block style. Every check takes TEXT and returns the problems it
 * finds, so the planted variants below go through the very same code as the
 * real file. A green run on the real file alone would prove nothing.
 *
 * What this does NOT prove: that GitHub accepts the file, that the actions
 * behave as their source says, or the run-time order of environment approval
 * and concurrency (REQ-3-GHA-07, to prove in P2).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PROFILES, ALL_PHASES } from "./deployProfiles.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOW = path.join(REPO, ".github", "workflows", "deploy.yml");
const REAL = fs.readFileSync(WORKFLOW, "utf8").replace(/\r\n/g, "\n");

const indentOf = (line) => line.match(/^ */)[0].length;
const meaningful = (line) => line.trim() !== "" && !line.trim().startsWith("#");

/** The lines of the block opened by `key:` at `indent`, or null. */
function block(lines, key, indent) {
  const start = lines.findIndex((l) => l === `${" ".repeat(indent)}${key}:` || l.startsWith(`${" ".repeat(indent)}${key}: `));
  if (start < 0) return null;
  const out = [lines[start]];
  for (const l of lines.slice(start + 1)) {
    if (meaningful(l) && indentOf(l) <= indent) break;
    out.push(l);
  }
  return out;
}

function jobs(text) {
  const lines = text.split("\n");
  const all = block(lines, "jobs", 0) ?? [];
  const names = all.filter((l) => /^ {2}[A-Za-z][\w-]*:\s*$/.test(l)).map((l) => l.trim().slice(0, -1));
  return Object.fromEntries(names.map((n) => [n, block(all, n, 2)]));
}

/** Steps of a job, each as its lines. */
function steps(jobLines) {
  const s = block(jobLines, "steps", 4) ?? [];
  const out = [];
  for (const l of s.slice(1)) {
    if (/^ {6}- /.test(l)) out.push([l]);
    else if (out.length) out[out.length - 1].push(l);
  }
  return out;
}
const stepNamed = (jobLines, name) => steps(jobLines).find((st) => st[0].includes(`name: ${name}`));
const options = (text, input) => {
  const lines = text.split("\n");
  const inp = block(lines, input, 6) ?? [];
  const opts = block(inp, "options", 8) ?? [];
  return opts.slice(1).map((l) => l.trim()).filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim());
};

const PROBLEMS = {
  "only workflow_dispatch triggers it": (text) => {
    const on = block(text.split("\n"), "on", 0) ?? [];
    const triggers = on.filter((l) => /^ {2}[\w-]+:/.test(l)).map((l) => l.trim().split(":")[0]);
    return triggers.join(",") === "workflow_dispatch" ? [] : [`triggers: ${triggers.join(",")}`];
  },
  "every action is pinned by full SHA (GHA-01)": (text) =>
    text.split("\n").filter((l) => /^\s*(?:-\s+)?uses:/.test(l) && !/@[0-9a-f]{40}(\s|$)/.test(l)).map((l) => l.trim()),
  "no cache anywhere (GHA-01)": (text) =>
    text.split("\n").filter((l) => meaningful(l) && /^\s*(?:cache|cache-dependency-path):/.test(l)).map((l) => l.trim()),
  "jobs gate → build → deploy": (text) => {
    const j = jobs(text);
    const bad = [];
    if (Object.keys(j).join(",") !== "gate,build,deploy") bad.push(`jobs: ${Object.keys(j).join(",")}`);
    if (!j.build?.some((l) => l.trim() === "needs: gate")) bad.push("build does not need gate");
    if (!j.deploy?.some((l) => l.trim() === "needs: [gate, build]")) bad.push("deploy does not need gate and build");
    return bad;
  },
  "id-token: write only on the deploy job (GHA-02)": (text) => {
    const j = jobs(text);
    // ANY id-token key, whatever its value or quoting, and the shorthand
    // permission sets that include it (review L3, MINEUR C).
    const isIdToken = (l) => meaningful(l) && /^\s*["']?id-token["']?\s*:/.test(l);
    const bad = text.split("\n").filter((l) => meaningful(l) && /permissions:\s*["']?(?:write-all|read-all)/.test(l)).map((l) => l.trim());
    const inDeploy = (j.deploy ?? []).filter(isIdToken);
    const total = text.split("\n").filter(isIdToken);
    if (total.length !== 1 || inDeploy.length !== 1) bad.push(`id-token keys: deploy ${inDeploy.length}, file ${total.length}`);
    if (inDeploy.length === 1 && !/:\s*write\s*$/.test(inDeploy[0])) bad.push(`deploy id-token: ${inDeploy[0].trim()}`);
    return bad;
  },
  "functions/lib never travels in the artefact (review L3, MAJEUR A)": (text) => {
    const upload = stepNamed(jobs(text).build ?? [], "Upload the build artefact") ?? [];
    return upload.some((l) => /functions\/lib/.test(l)) || !upload.length ? ["functions/lib uploaded (or no upload step)"] : [];
  },
  "gate and build carry no identity and no environment (GHA-03)": (text) => {
    const j = jobs(text);
    const bad = [];
    for (const name of ["gate", "build"]) {
      for (const l of j[name] ?? []) {
        if (/^\s*environment:/.test(l)) bad.push(`${name}: environment`);
        if (/google-github-actions\/auth/.test(l)) bad.push(`${name}: auth action`);
      }
    }
    return bad;
  },
  "deploy runs in the profile's environment, same expression as RUN-01 (GHA-04)": (text) => {
    const envExpr = text.split("\n").find((l) => /^ {2}PHARMAPP_DEPLOY_ENVIRONMENT:/.test(l))?.split(": ").slice(1).join(": ");
    const jobExpr = jobs(text).deploy?.find((l) => /^ {4}environment:/.test(l))?.split(": ").slice(1).join(": ");
    if (!envExpr || envExpr !== jobExpr) return [`env '${envExpr}' vs job '${jobExpr}'`];
    // Fail towards approval: only the staging id may select 'staging'.
    return /inputs\.project == 'mediexchange-staging' && 'staging' \|\| 'production'/.test(jobExpr) ? [] : [`expression ${jobExpr}`];
  },
  "one concurrency group 'deploy' on the deploy job, never cancelled (GHA-07)": (text) => {
    const c = block(jobs(text).deploy ?? [], "concurrency", 4) ?? [];
    const top = block(text.split("\n"), "concurrency", 0);
    const bad = [];
    if (!c.some((l) => l.trim() === "group: deploy")) bad.push("group");
    if (!c.some((l) => l.trim() === "cancel-in-progress: false")) bad.push("cancel-in-progress");
    if (top) bad.push("workflow-level concurrency");
    return bad;
  },
  "build stage runs without identity, deploy stage scrubbed (GHA-03/04)": (text) => {
    const j = jobs(text);
    const build = stepNamed(j.build ?? [], "Build stage")?.join("\n") ?? "";
    const deployLines = stepNamed(j.deploy ?? [], "Deploy stage") ?? [];
    const deploy = deployLines.join("\n").replace(/\n\s+/g, " ");
    const bad = [];
    // Folded (`>-`) joins the lines into ONE command. A literal block (`|`)
    // would run `env -u …` alone (printing the job environment to a public
    // log) and npm unscrubbed (review L3, MINEUR C).
    const runHeader = deployLines.find((l) => /^\s*run:/.test(l)) ?? "";
    if (!/^\s*run:\s*>-?\s*$/.test(runHeader) && !/^\s*run:\s*env -u /.test(runHeader)) bad.push(`deploy run header: ${runHeader.trim()}`);
    if (!/npm run deploy -- "\$PHASE" --project="\$PROJECT" --stage=build/.test(build)) bad.push("build invocation");
    if (!/env -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_URL -u GITHUB_TOKEN npm run deploy -- "\$PHASE" --project="\$PROJECT" --stage=deploy/.test(deploy)) {
      bad.push("deploy invocation not scrubbed");
    }
    return bad;
  },
  "deploy job order: checkout, artefact, then identity, then the deployer (GHA-04/09)": (text) => {
    const names = steps(jobs(text).deploy ?? []).map((st) => st[0].replace(/^\s*- name:\s*/, ""));
    const at = (n) => names.findIndex((x) => x.startsWith(n));
    const order = ["Checkout the dispatched SHA", "Download the build artefact", "Authenticate to Google Cloud", "Deploy stage"].map(at);
    return order.every((i) => i >= 0) && order.every((i, k) => k === 0 || order[k - 1] < i) ? [] : [`order ${names.join(" | ")}`];
  },
  "no checkout leaves a token in .git/config": (text) =>
    text.split("\n").flatMap((l, i, all) => {
      if (!/uses: actions\/checkout@/.test(l)) return [];
      const rest = all.slice(i + 1, i + 8).join("\n");
      return /persist-credentials: false/.test(rest) ? [] : [`line ${i + 1}`];
    }),
  "gate validates the SHA in its first step, then checks the floor by git (GHA-10, PROMO-07)": (text) => {
    const g = steps(jobs(text).gate ?? []);
    const bad = [];
    const first = g[0]?.join("\n") ?? "";
    if (!first.includes("^[0-9a-f]{40}$")) bad.push("first step does not validate the SHA");
    if (!first.includes('"refs/heads/main"')) bad.push("first step does not require main");
    const floor = (g.find((st) => st[0].includes("Deployer floor")) ?? []).filter(meaningful).join("\n");
    // Each check must be a refusing `if ! …; then … exit 1` (review L3,
    // MINEUR C: a bare substring would accept `… || true`).
    for (const needle of [
      'if [ -z "$min" ]; then',
      'if ! git cat-file -e "${PHARMAPP_DEPLOY_SHA}^{commit}"; then',
      'if ! git merge-base --is-ancestor "$PHARMAPP_DEPLOY_SHA" "$GITHUB_SHA"; then',
      'if ! grep -qxF "$PHARMAPP_DEPLOY_SHA" "$RUNNER_TEMP/first-parent"; then',
      'if ! git merge-base --is-ancestor "$min" "$PHARMAPP_DEPLOY_SHA"; then',
    ]) {
      const at = floor.indexOf(needle);
      if (at < 0) { bad.push(`floor lacks: ${needle}`); continue; }
      if (!/^[^\n]*\n[^\n]*exit 1/.test(floor.slice(at))) bad.push(`no exit 1 after: ${needle}`);
    }
    if (!floor.includes("set -euo pipefail")) bad.push("floor without set -euo pipefail");
    if (/\|\|\s*true|\|\|\s*:/.test(floor)) bad.push("a floor check is neutralised");
    if (!floor.includes('min=$(sed -n')) bad.push("floor does not read MIN_DEPLOYER_SHA");
    if (/rev-list[^\n]*\|\s*grep/.test(floor)) bad.push("rev-list piped into grep under pipefail");
    return bad;
  },
  "recette secrets reach only the recette step, staging only, scrubbed (L5, GHA-08)": (text) => {
    const bad = [];
    const j = jobs(text);
    const recette = stepNamed(j.deploy ?? [], "Recette stage") ?? [];
    const deploy = stepNamed(j.deploy ?? [], "Deploy stage") ?? [];
    if (!recette.length) return ["no recette step"];
    const ifLine = (st) => (st.find((l) => /^\s*if:/.test(l)) ?? "").trim();
    if (ifLine(recette) !== "if: env.PHASE == 'recette' && env.PHARMAPP_DEPLOY_ENVIRONMENT == 'staging'") bad.push(`recette guard: ${ifLine(recette)}`);
    if (ifLine(deploy) !== "if: env.PHASE != 'recette'") bad.push(`deploy guard: ${ifLine(deploy)}`);
    const flat = recette.join("\n").replace(/\n\s+/g, " ");
    if (!/run: >- env -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_URL -u GITHUB_TOKEN npm run deploy -- "\$PHASE" --project="\$PROJECT" --stage=deploy/.test(flat)) {
      bad.push("recette invocation not scrubbed");
    }
    const lines = text.split("\n");
    const start = lines.indexOf(recette[0]);
    lines.forEach((l, i) => {
      if (meaningful(l) && /secrets\./.test(l) && !(i > start && i < start + recette.length)) bad.push(`secret outside the recette step: line ${i + 1}`);
    });
    return bad;
  },
  "dispatch choices are exactly the profiles' projects and phases": (text) => {
    const bad = [];
    const projects = Object.values(PROFILES).map((p) => p.projectId).sort();
    if (options(text, "project").sort().join(",") !== projects.join(",")) bad.push(`projects ${options(text, "project")}`);
    const phases = [...new Set(Object.values(PROFILES).flatMap((p) => p.phases))];
    const offered = options(text, "phase");
    if (offered.sort().join(",") !== [...phases].sort().join(",")) bad.push(`phases ${offered}`);
    if (offered.some((p) => !ALL_PHASES.includes(p))) bad.push("unknown phase offered");
    return bad;
  },
};

describe("L3 — deploy.yml structure", () => {
  for (const [label, check] of Object.entries(PROBLEMS)) {
    test(label, () => assert.deepEqual(check(REAL), []));
  }

  test("the WIF credentials file is git-ignored (GHA-09)", () => {
    const out = execFileSync("git", ["check-ignore", "-v", "gha-creds-0123456789abcdef.json"], { cwd: REPO, encoding: "utf8" });
    assert.match(out, /gha-creds-\*\.json/);
  });
});

describe("L3 — the structure checks bite (planted variants of the real file)", () => {
  const swap = (from, to) => {
    assert.ok(REAL.includes(from), `probe anchor missing: ${from}`);
    return REAL.replace(from, to);
  };
  const cases = [
    ["only workflow_dispatch triggers it", swap("on:\n  workflow_dispatch:", "on:\n  push:\n  workflow_dispatch:")],
    ["every action is pinned by full SHA (GHA-01)", swap("@ea165f8d65b6e75b540449e92b4886f43607fa02", "@v4")],
    ["no cache anywhere (GHA-01)", swap('          node-version: "22"\n', '          node-version: "22"\n          cache: npm\n')],
    ["jobs gate → build → deploy", swap("    needs: [gate, build]", "    needs: [build]")],
    ["id-token: write only on the deploy job (GHA-02)", swap("permissions:\n  contents: read\n  actions: read", "permissions:\n  id-token: write\n  contents: read\n  actions: read")],
    ["gate and build carry no identity and no environment (GHA-03)", swap("    needs: gate\n", "    needs: gate\n    environment: staging\n")],
    ["deploy runs in the profile's environment, same expression as RUN-01 (GHA-04)",
      swap("    environment: ${{ inputs.project == 'mediexchange-staging' && 'staging' || 'production' }}", "    environment: staging")],
    ["one concurrency group 'deploy' on the deploy job, never cancelled (GHA-07)", swap("      cancel-in-progress: false", "      cancel-in-progress: true")],
    ["build stage runs without identity, deploy stage scrubbed (GHA-03/04)", swap("env -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_URL -u GITHUB_TOKEN", "env -u GITHUB_TOKEN")],
    ["deploy job order: checkout, artefact, then identity, then the deployer (GHA-04/09)",
      swap("      - name: Download the build artefact", "      - name: Fetch the build artefact")],
    ["no checkout leaves a token in .git/config", swap("          fetch-depth: 0\n          persist-credentials: false", "          fetch-depth: 0")],
    ["gate validates the SHA in its first step, then checks the floor by git (GHA-10, PROMO-07)",
      swap('git rev-list --first-parent "$GITHUB_SHA" > "$RUNNER_TEMP/first-parent"', 'git rev-list --first-parent "$GITHUB_SHA" | grep -qxF "$PHARMAPP_DEPLOY_SHA"')],
    ["dispatch choices are exactly the profiles' projects and phases", swap("          - verify\n", "          - verify\n          - recette\n")],
    // Review L3, MINEUR C: the three variants that used to stay green.
    ["id-token: write only on the deploy job (GHA-02)", swap("    needs: gate\n    runs-on: ubuntu-latest\n    timeout-minutes: 90\n    permissions:\n      contents: read\n",
      "    needs: gate\n    runs-on: ubuntu-latest\n    timeout-minutes: 90\n    permissions: write-all\n")],
    ["id-token: write only on the deploy job (GHA-02)", swap("    needs: gate\n    runs-on: ubuntu-latest\n    timeout-minutes: 90\n    permissions:\n      contents: read\n",
      "    needs: gate\n    runs-on: ubuntu-latest\n    timeout-minutes: 90\n    permissions:\n      contents: read\n      id-token: 'write'\n")],
    ["build stage runs without identity, deploy stage scrubbed (GHA-03/04)", swap("        run: >-\n          env -u", "        run: |\n          env -u")],
    ["gate validates the SHA in its first step, then checks the floor by git (GHA-10, PROMO-07)",
      swap('if ! git merge-base --is-ancestor "$min" "$PHARMAPP_DEPLOY_SHA"; then', 'if ! git merge-base --is-ancestor "$min" "$PHARMAPP_DEPLOY_SHA" || true; then')],
    ["recette secrets reach only the recette step, staging only, scrubbed (L5, GHA-08)",
      swap("secrets.PHARMAPP_RECETTE_COURIER_PASSWORD }}\n        run: >-\n          env -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_URL -u GITHUB_TOKEN",
        "secrets.PHARMAPP_RECETTE_COURIER_PASSWORD }}\n        run: >-\n          env -u GITHUB_TOKEN")],
    ["recette secrets reach only the recette step, staging only, scrubbed (L5, GHA-08)",
      swap("        if: env.PHASE != 'recette'\n        env:\n",
        "        if: env.PHASE != 'recette'\n        env:\n          PHARMAPP_RECETTE_SELLER_PASSWORD: ${{ secrets.PHARMAPP_RECETTE_SELLER_PASSWORD }}\n")],
    ["recette secrets reach only the recette step, staging only, scrubbed (L5, GHA-08)",
      swap("if: env.PHASE == 'recette' && env.PHARMAPP_DEPLOY_ENVIRONMENT == 'staging'", "if: env.PHASE == 'recette'")],
    ["recette secrets reach only the recette step, staging only, scrubbed (L5, GHA-08)",
      swap("        if: env.PHASE != 'recette'\n", "")],
    ["functions/lib never travels in the artefact (review L3, MAJEUR A)", swap("            .deploy/build/manifest.json\n", "            .deploy/build/manifest.json\n            functions/lib/\n")],
  ];
  for (const [label, text] of cases) {
    test(`planted: ${label}`, () => assert.notDeepEqual(PROBLEMS[label](text), [], "the planted defect was not seen"));
  }
});

// ---------------------------------------------------------------------------
// REQ-3-CI-01 (contract v3.3) — ci.yml's deploy-build job runs the build stage
// of a staging expand under the same conditions as deploy.yml's build job.
// The check compares the two jobs step by step; the ONLY tolerated
// differences are listed in DEPLOY_ONLY_LINES (they read dispatch inputs, which
// ci.yml does not have) and the upload step, which ci.yml must not have.
//
// Text, not YAML semantics: an equivalent rewrite on one side only (keys
// reordered, other quoting, flow style, an anchor, an edited end-of-line
// comment such as `# v4.4.0`) is reported as a divergence. That is a false
// positive by design and fails closed: mirror the edit on the other side.
// ---------------------------------------------------------------------------
const CI_WORKFLOW = path.join(REPO, ".github", "workflows", "ci.yml");
const REAL_CI = fs.readFileSync(CI_WORKFLOW, "utf8").replace(/\r\n/g, "\n");

const DEPLOY_ONLY_LINES = new Set([
  // deploy.yml extracts the dispatched SHA; ci.yml the tested commit (default).
  "ref: ${{ inputs.sha }}",
  // deploy.yml builds Flutter for expand only; ci.yml always runs expand.
  "if: inputs.phase == 'expand'",
]);
// Both jobs' keys are frozen: a key added on EITHER side (job env, container,
// defaults, services, if, continue-on-error…) changes the conditions of one
// job only (architect review CI-01, MAJEUR-1). deploy.yml's PROJECT, PHASE and
// SHA come from its workflow env, compared by name below.
const CI_JOB_KEYS = ["name", "runs-on", "timeout-minutes", "permissions", "env", "steps"];
const DEPLOY_BUILD_KEYS = ["name", "needs", "runs-on", "timeout-minutes", "permissions", "steps"];
// REQ-3-CI-01 « à chaque push et pull request »: no branch, path or type filter.
const CI_TRIGGERS = ["  push:", "  pull_request:"];

/** A step as comparable lines: no comment, no name, first line as a plain key. */
const stepBody = (st) => st.filter(meaningful)
  .map((l, i) => (i === 0 ? l.replace(/^ {6}- /, " ".repeat(8)) : l).replace(/\s+$/, ""))
  .filter((l) => !/^ {8}name:/.test(l));

/** `key: value` pairs of a mapping block's direct children. */
const mapping = (lines, indent) => (lines ?? []).slice(1).filter(meaningful)
  .filter((l) => indentOf(l) === indent)
  .map((l) => l.trim());

function ciParityProblems(ciText, deployText) {
  const bad = [];
  const ciJob = jobs(ciText)["deploy-build"];
  const deployJob = jobs(deployText).build;
  if (!ciJob) return ["ci.yml has no deploy-build job"];
  if (!deployJob) return ["deploy.yml has no build job"];

  // Job shape: nothing that could skip it, soften it, hand it an identity, or
  // run one job under conditions the other does not have.
  const jobKeys = (job) => job.slice(1).filter((l) => meaningful(l) && indentOf(l) === 4).map((l) => l.trim().split(":")[0]);
  if (jobKeys(ciJob).join(",") !== CI_JOB_KEYS.join(",")) bad.push(`deploy-build keys: ${jobKeys(ciJob).join(",")}`);
  if (jobKeys(deployJob).join(",") !== DEPLOY_BUILD_KEYS.join(",")) bad.push(`deploy.yml build keys: ${jobKeys(deployJob).join(",")}`);
  const scalar = (job, key) => job.find((l) => l.startsWith(`    ${key}:`))?.trim();
  for (const key of ["runs-on", "timeout-minutes"]) {
    if (scalar(ciJob, key) !== scalar(deployJob, key)) bad.push(`${key}: ci '${scalar(ciJob, key)}' vs deploy '${scalar(deployJob, key)}'`);
  }
  const perms = (job) => mapping(block(job, "permissions", 4), 6).join(",");
  if (perms(ciJob) !== "contents: read" || perms(deployJob) !== "contents: read") {
    bad.push(`permissions: ci '${perms(ciJob)}' vs deploy '${perms(deployJob)}'`);
  }
  for (const l of ciJob) {
    if (!meaningful(l)) continue;
    if (/^\s*environment:/.test(l)) bad.push("deploy-build declares an environment");
    if (/id-token/.test(l)) bad.push("deploy-build mentions id-token");
    if (/upload-artifact|google-github-actions\/auth|secrets\./.test(l)) bad.push(`deploy-build: ${l.trim()}`);
  }
  const ciLines = ciText.split("\n");
  if (block(ciLines, "env", 0)) bad.push("ci.yml has a workflow-level env");
  if (block(ciLines, "defaults", 0)) bad.push("ci.yml has workflow-level defaults");
  if (block(deployText.split("\n"), "defaults", 0)) bad.push("deploy.yml has workflow-level defaults");
  if (ciLines.some((l) => meaningful(l) && /id-token|write-all/.test(l))) bad.push("ci.yml grants id-token or write-all");
  const triggers = (block(ciLines, "on", 0) ?? []).slice(1).filter(meaningful).map((l) => l.replace(/\s+$/, ""));
  if (triggers.join("|") !== CI_TRIGGERS.join("|")) bad.push(`ci.yml triggers: ${triggers.map((l) => l.trim()).join(" ")}`);

  // Job env: deploy.yml's workflow env names, minus the environment (the build
  // stage needs none since v3.3), with the values a staging expand needs.
  const deployEnvKeys = mapping(block(deployText.split("\n"), "env", 0), 2).map((l) => l.split(":")[0]);
  const expectedKeys = deployEnvKeys.filter((k) => k !== "PHARMAPP_DEPLOY_ENVIRONMENT");
  const ciEnv = mapping(block(ciJob, "env", 4), 6);
  const want = [`PROJECT: ${PROFILES.staging.projectId}`, "PHASE: expand", "PHARMAPP_DEPLOY_SHA: ${{ github.sha }}"];
  if (ciEnv.map((l) => l.split(":")[0]).join(",") !== expectedKeys.join(",")) {
    bad.push(`job env names ${ciEnv.map((l) => l.split(":")[0])} vs deploy.yml ${expectedKeys}`);
  }
  if (ciEnv.join("\n") !== want.join("\n")) bad.push(`job env: ${ciEnv.join(" | ")}`);

  // Steps: the same, in the same order, line for line. Only deploy.yml's LAST
  // step is set aside, and only if it is the upload (an earlier step merely
  // NAMED like it is compared like any other; re-review CI-01, remark 1).
  const allDeploySteps = steps(deployJob);
  const uploadLast = (allDeploySteps.at(-1) ?? []).some((l) => /^\s*uses: actions\/upload-artifact@/.test(l));
  if (!uploadLast) bad.push("deploy.yml build does not end with its upload step");
  const deploySteps = (uploadLast ? allDeploySteps.slice(0, -1) : allDeploySteps)
    .map((st) => stepBody(st).filter((l) => !DEPLOY_ONLY_LINES.has(l.trim())));
  const ciSteps = steps(ciJob).map(stepBody);
  if (ciSteps.length !== deploySteps.length) bad.push(`steps: ci ${ciSteps.length} vs deploy ${deploySteps.length}`);
  for (let i = 0; i < Math.max(ciSteps.length, deploySteps.length); i += 1) {
    const a = ciSteps[i] ?? [];
    const b = deploySteps[i] ?? [];
    const n = Math.max(a.length, b.length);
    for (let k = 0; k < n; k += 1) {
      if (a[k] !== b[k]) { bad.push(`step ${i + 1}, line ${k + 1}: ci '${a[k]?.trim()}' vs deploy '${b[k]?.trim()}'`); break; }
    }
  }
  // The comparison would also pass if both lost these: pin them positively.
  const flat = ciSteps.flat().map((l) => l.trim());
  for (const needle of [
    'FLUTTER_VERSION: "3.35.3"', 'FLUTTER_SHA256: "791550652e29a9588815c0e3aac7cf7cd1d1d5d6a1f1631d46cb146e8a2e1a1d"',
    'echo "$FLUTTER_SHA256  $RUNNER_TEMP/$archive" | sha256sum -c -', 'node-version: "22"', 'java-version: "21"',
    "persist-credentials: false", 'run: npm run deploy -- "$PHASE" --project="$PROJECT" --stage=build',
  ]) {
    if (!flat.includes(needle)) bad.push(`deploy-build lacks: ${needle}`);
  }
  if (flat.some((l) => /^(?:cache|cache-dependency-path):/.test(l))) bad.push("deploy-build uses a cache");
  return bad;
}

describe("REQ-3-CI-01 — ci.yml deploy-build mirrors deploy.yml build", () => {
  test("the real files are in parity", () => assert.deepEqual(ciParityProblems(REAL_CI, REAL), []));

  test("every action of ci.yml is pinned by full SHA, and no checkout keeps a token", () => {
    assert.deepEqual(PROBLEMS["every action is pinned by full SHA (GHA-01)"](REAL_CI), []);
    assert.deepEqual(PROBLEMS["no checkout leaves a token in .git/config"](jobs(REAL_CI)["deploy-build"].join("\n")), []);
  });
});

describe("REQ-3-CI-01 — the parity check bites (planted divergences)", () => {
  const marker = "\n  deploy-build:\n";
  /** Replaces `from` inside ci.yml's deploy-build job only. */
  const ci = (from, to) => {
    const at = REAL_CI.indexOf(marker);
    assert.ok(at >= 0, "deploy-build job missing");
    const head = REAL_CI.slice(0, at);
    const job = REAL_CI.slice(at);
    assert.ok(job.includes(from), `probe anchor missing in deploy-build: ${from}`);
    return [head + job.replace(from, to), REAL];
  };
  /** Replaces `from` inside deploy.yml's build job only. */
  const dep = (from, to) => {
    const start = REAL.indexOf("\n  build:\n");
    const end = REAL.indexOf("\n  deploy:\n");
    const job = REAL.slice(start, end);
    assert.ok(job.includes(from), `probe anchor missing in deploy.yml build: ${from}`);
    return [REAL_CI, REAL.slice(0, start) + job.replace(from, to) + REAL.slice(end)];
  };
  /** The same replacement in BOTH jobs: only the positive pins can see it. */
  const both = (from, to) => [ci(from, to)[0], dep(from, to)[1]];
  /** Whole-file replacements, for workflow-level keys. */
  const ciTop = (from, to) => {
    assert.ok(REAL_CI.includes(from), `probe anchor missing in ci.yml: ${from}`);
    return [REAL_CI.replace(from, to), REAL];
  };
  const depTop = (from, to) => {
    assert.ok(REAL.includes(from), `probe anchor missing in deploy.yml: ${from}`);
    return [REAL_CI, REAL.replace(from, to)];
  };
  const DEPLOY_SENDER = "          PHARMAPP_PROD_ADMIN_SENDER_ID: ${{ vars.PHARMAPP_PROD_ADMIN_SENDER_ID }}\n";
  const CHECKSUM = '          echo "$FLUTTER_SHA256  $RUNNER_TEMP/$archive" | sha256sum -c -\n';
  // [label, [ci.yml text, deploy.yml text], message(s) the INTENDED check must
  // report]. Non-empty is not enough (architect review CI-01, hollow tests):
  // each variant names the check it proves.
  const cases = [
    // Step-by-step comparison.
    ["Flutter version (ci side)", ci('FLUTTER_VERSION: "3.35.3"', 'FLUTTER_VERSION: "3.35.4"'), `ci 'FLUTTER_VERSION: "3.35.4"'`],
    ["Flutter checksum (ci side)", ci('FLUTTER_SHA256: "79155', 'FLUTTER_SHA256: "89155'), `ci 'FLUTTER_SHA256: "8915`],
    ["Flutter version (deploy side)", dep('FLUTTER_VERSION: "3.35.3"', 'FLUTTER_VERSION: "3.36.0"'), `deploy 'FLUTTER_VERSION: "3.36.0"'`],
    ["Flutter checksum check removed (ci side)", ci(CHECKSUM, ""), [`deploy 'echo "$FLUTTER_SHA256`, 'deploy-build lacks: echo "$FLUTTER_SHA256']],
    ["Flutter step skipped by a condition", ci("      - name: Flutter SDK, pinned by version and checksum (REQ-3-GHA-01)\n",
      "      - name: Flutter SDK, pinned by version and checksum (REQ-3-GHA-01)\n        if: github.event_name == 'push'\n"), "ci 'if: github.event_name == 'push''"],
    ["deploy.yml Flutter condition changed", dep("if: inputs.phase == 'expand'", "if: inputs.phase != 'preflight'"), "deploy 'if: inputs.phase != 'preflight''"],
    ["Node version", ci('node-version: "22"', 'node-version: "20"'), `ci 'node-version: "20"'`],
    ["Node cache (ci side)", ci('node-version: "22"\n', 'node-version: "22"\n          cache: npm\n'), ["ci 'cache: npm'", "deploy-build uses a cache"]],
    ["Java version", ci('java-version: "21"', 'java-version: "17"'), `ci 'java-version: "17"'`],
    ["Java distribution", ci("distribution: temurin", "distribution: zulu"), "ci 'distribution: zulu'"],
    ["action pin", ci("actions/setup-java@d7793b545071e98d581d3bf084a51c3213318a07", "actions/setup-java@v4"), "ci 'uses: actions/setup-java@v4"],
    ["build command", ci('run: npm run deploy -- "$PHASE" --project="$PROJECT" --stage=build', 'run: npm run deploy -- preflight --project="$PROJECT" --stage=build'),
      "ci 'run: npm run deploy -- preflight"],
    ["build command (deploy side)", dep('--project="$PROJECT" --stage=build', '--project="$PROJECT" --stage=build --verbose'), "--stage=build --verbose'"],
    ["web variable dropped (ci side)", ci(DEPLOY_SENDER, ""), "deploy 'PHARMAPP_PROD_ADMIN_SENDER_ID: ${{ vars.PHARMAPP_PROD_ADMIN_SENDER_ID }}'"],
    ["web variable re-sourced", ci("${{ vars.PHARMAPP_STAGING_APP_API_KEY }}", "${{ vars.PHARMAPP_PROD_APP_API_KEY }}"),
      "ci 'PHARMAPP_STAGING_APP_API_KEY: ${{ vars.PHARMAPP_PROD_APP_API_KEY }}'"],
    ["web variable added on deploy side only", dep(DEPLOY_SENDER, DEPLOY_SENDER + "          PHARMAPP_EXTRA: ${{ vars.PHARMAPP_EXTRA }}\n"), "deploy 'PHARMAPP_EXTRA: ${{ vars.PHARMAPP_EXTRA }}'"],
    ["checkout of another ref", ci("          persist-credentials: false\n", "          ref: main\n          persist-credentials: false\n"), "ci 'ref: main'"],
    ["artefact published", ci('        run: npm run deploy -- "$PHASE" --project="$PROJECT" --stage=build\n',
      '        run: npm run deploy -- "$PHASE" --project="$PROJECT" --stage=build\n\n      - name: Upload\n        uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2\n        with:\n          name: x\n          path: .deploy/\n'),
      ["deploy-build: uses: actions/upload-artifact@", "steps: ci 6 vs deploy 5"]],
    ["a secret reaches the job", ci(DEPLOY_SENDER, DEPLOY_SENDER + "          PHARMAPP_X: ${{ secrets.PHARMAPP_X }}\n"), "deploy-build: PHARMAPP_X: ${{ secrets.PHARMAPP_X }}"],
    // Positive pins: the same loss on both sides passes the comparison.
    ["both sides lose the checksum check", both(CHECKSUM, ""), 'deploy-build lacks: echo "$FLUTTER_SHA256  $RUNNER_TEMP/$archive" | sha256sum -c -'],
    ["both sides move Flutter", both('FLUTTER_VERSION: "3.35.3"', 'FLUTTER_VERSION: "3.36.0"'), 'deploy-build lacks: FLUTTER_VERSION: "3.35.3"'],
    ["both sides lose persist-credentials", both("          persist-credentials: false\n", ""), "deploy-build lacks: persist-credentials: false"],
    ["both sides add a cache", both('node-version: "22"\n', 'node-version: "22"\n          cache: npm\n'), "deploy-build uses a cache"],
    ["checkout keeps its token (ci side)", ci("        with:\n          persist-credentials: false\n", ""), "deploy-build lacks: persist-credentials: false"],
    // Job env.
    ["phase", ci("      PHASE: expand", "      PHASE: preflight"), "job env: PROJECT: mediexchange-staging | PHASE: preflight"],
    ["project", ci("      PROJECT: mediexchange-staging", "      PROJECT: demo-pharmapp"), "job env: PROJECT: demo-pharmapp"],
    ["tested SHA source", ci("PHARMAPP_DEPLOY_SHA: ${{ github.sha }}", "PHARMAPP_DEPLOY_SHA: ${{ github.event.pull_request.head.sha }}"),
      "PHARMAPP_DEPLOY_SHA: ${{ github.event.pull_request.head.sha }}"],
    ["deploy.yml workflow env gains a variable", depTop("\n  PHARMAPP_DEPLOY_SHA: ${{ inputs.sha }}\n", "\n  PHARMAPP_DEPLOY_SHA: ${{ inputs.sha }}\n  PHARMAPP_EXTRA_INPUT: x\n"),
      "job env names"],
    // Job shape, ci side.
    ["id-token on the job", ci("    permissions:\n      contents: read\n", "    permissions:\n      contents: read\n      id-token: write\n"),
      ["deploy-build mentions id-token", "permissions: ci 'contents: read,id-token: write'"]],
    ["contents: write on the job", ci("    permissions:\n      contents: read\n", "    permissions:\n      contents: write\n"), "permissions: ci 'contents: write'"],
    ["environment", ci("    timeout-minutes: 90\n", "    timeout-minutes: 90\n    environment: staging\n"),
      ["deploy-build declares an environment", "deploy-build keys: name,runs-on,timeout-minutes,environment"]],
    ["non-blocking job", ci("    timeout-minutes: 90\n", "    timeout-minutes: 90\n    continue-on-error: true\n"), "deploy-build keys: name,runs-on,timeout-minutes,continue-on-error"],
    ["job-level condition", ci("    runs-on: ubuntu-latest\n", "    if: github.event_name == 'push'\n    runs-on: ubuntu-latest\n"), "deploy-build keys: name,if,runs-on"],
    ["runner", ci("    runs-on: ubuntu-latest\n", "    runs-on: ubuntu-22.04\n"), "runs-on: ci 'runs-on: ubuntu-22.04'"],
    ["timeout (ci side)", ci("    timeout-minutes: 90\n", "    timeout-minutes: 1\n"), "timeout-minutes: ci 'timeout-minutes: 1'"],
    ["job renamed", ci("  deploy-build:\n    name: deploy-build", "  deploy-build-x:\n    name: deploy-build"), "ci.yml has no deploy-build job"],
    ["deploy.yml build job renamed", depTop("\n  build:\n    name: build\n", "\n  build-x:\n    name: build\n"), "deploy.yml has no build job"],
    ["a deploy.yml step named like the upload, before the build", dep("      - name: Build stage (no identity)\n",
      '      - name: Upload the build artefact\n        run: echo "NODE_OPTIONS=--max-old-space-size=256" >> "$GITHUB_ENV"\n\n      - name: Build stage (no identity)\n'),
      "steps: ci 5 vs deploy 6"],
    ["deploy.yml build no longer ends with the upload", dep("        uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2\n", "        run: echo no-upload\n"),
      "deploy.yml build does not end with its upload step"],
    // Job shape, deploy side (architect review CI-01, MAJEUR-1).
    ["deploy.yml build gains a job env", dep("    timeout-minutes: 90\n", "    timeout-minutes: 90\n    env:\n      NODE_OPTIONS: --max-old-space-size=256\n"),
      "deploy.yml build keys: name,needs,runs-on,timeout-minutes,env,permissions,steps"],
    ["deploy.yml build gains a container", dep("    timeout-minutes: 90\n", "    timeout-minutes: 90\n    container: node:20\n"),
      "deploy.yml build keys: name,needs,runs-on,timeout-minutes,container,permissions,steps"],
    ["deploy.yml build gains defaults", dep("    timeout-minutes: 90\n", "    timeout-minutes: 90\n    defaults:\n      run:\n        shell: bash -x {0}\n"),
      "deploy.yml build keys: name,needs,runs-on,timeout-minutes,defaults,permissions,steps"],
    ["timeout (deploy side)", dep("    timeout-minutes: 90\n", "    timeout-minutes: 60\n"), "timeout-minutes: ci 'timeout-minutes: 90' vs deploy 'timeout-minutes: 60'"],
    ["deploy.yml build permissions widened", dep("    permissions:\n      contents: read\n", "    permissions:\n      contents: read\n      actions: read\n"),
      "permissions: ci 'contents: read' vs deploy 'contents: read,actions: read'"],
    // Workflow level.
    ["ci.yml workflow-level env", ciTop("permissions:\n  contents: read\n", "permissions:\n  contents: read\n\nenv:\n  GOOGLE_APPLICATION_CREDENTIALS: /tmp/x.json\n"),
      "ci.yml has a workflow-level env"],
    ["ci.yml workflow-level id-token", ciTop("permissions:\n  contents: read\n", "permissions:\n  contents: read\n  id-token: write\n"), "ci.yml grants id-token or write-all"],
    ["ci.yml workflow-level defaults", ciTop("\njobs:\n", "\ndefaults:\n  run:\n    shell: bash -x {0}\n\njobs:\n"), "ci.yml has workflow-level defaults"],
    ["deploy.yml workflow-level defaults", depTop("\njobs:\n", "\ndefaults:\n  run:\n    working-directory: functions\n\njobs:\n"), "deploy.yml has workflow-level defaults"],
    ["ci.yml no longer runs on pull requests", ciTop("on:\n  push:\n  pull_request:\n", "on:\n  push:\n    branches: [main]\n"), "ci.yml triggers: push: branches: [main]"],
    ["ci.yml pull requests filtered out", ciTop("  pull_request:\n", "  pull_request:\n    paths-ignore: ['**']\n"), "ci.yml triggers: push: pull_request: paths-ignore: ['**']"],
  ];

  for (const [label, [ciText, deployText], expected] of cases) {
    test(`planted: ${label}`, () => {
      assert.notEqual(ciText + deployText, REAL_CI + REAL, "the probe changed nothing");
      const problems = ciParityProblems(ciText, deployText);
      for (const needle of [expected].flat()) {
        assert.ok(problems.some((p) => p.includes(needle)), `expected '${needle}' among ${JSON.stringify(problems)}`);
      }
    });
  }
});
