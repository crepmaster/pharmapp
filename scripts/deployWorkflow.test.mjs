/**
 * L3 — structure of .github/workflows/deploy.yml (step-3 contract §3.1 L3,
 * REQ-3-GHA-01/02/03/04/07/09/10, REQ-3-PROMO-07).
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
