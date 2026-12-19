/**
 * REQ-DEP-SURFACE-01 — no versioned surface can bypass the preflight gate.
 *
 * The earlier lots proved that "no SCRIPT deploys" is not enough: an agent
 * definition, a session-injected CLAUDE.md, or an authoritative document can
 * each carry a copyable `firebase deploy` that reaches production without ever
 * touching the gate. This suite discovers those surfaces dynamically — never a
 * fixed list — and fails if any active one carries a direct deployment.
 *
 * Archives and the ADR are deliberately exempt: they preserve the history of
 * what was removed, and their whole purpose is to still contain the old
 * wording under a non-executable banner.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROFILES, profileForProject } from "./deployProfiles.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");

/**
 * Options that may sit between the binary and its verb — `firebase
 * --project=X deploy` is the same bypass as `firebase deploy --project=X`, and
 * a guard that only knows the second is trivially sidestepped.
 */
const OPT = String.raw`(?:\s+--?[\w:.=\/-]+)*`;

/**
 * A direct-deployment command that bypasses `npm run deploy:staging`.
 *
 * Each tolerates an `npx` prefix and options before the verb. Line
 * continuations are joined by `normalise()` before matching, so a command
 * split across lines with a trailing `\` is caught too.
 */
const DEPLOY_PATTERNS = [
  new RegExp(String.raw`(?:npx\s+)?\bfirebase\b${OPT}\s+(?:deploy|hosting:channel:deploy)\b`, "i"),
  // L9: the CLI reached by its package name or by its JavaScript entry point.
  new RegExp(String.raw`\bnpx\s+firebase-tools\b${OPT}\s+(?:deploy|hosting:channel:deploy|functions:delete)\b`, "i"),
  new RegExp(String.raw`\bnode\b[^\n]*\bfirebase(?:-tools)?[\w./\\-]*\.(?:m?js|cjs)\b${OPT}\s+(?:deploy|hosting:channel:deploy|functions:delete)\b`, "i"),
  // L9: deleting a Function mutates the project outside the gate too.
  new RegExp(String.raw`(?:npx\s+)?\bfirebase(?:-tools)?\b${OPT}\s+functions:delete\b`, "i"),
  // `firebase use` selects the project a subsequent direct deploy would hit.
  new RegExp(String.raw`(?:npx\s+)?\bfirebase\b${OPT}\s+use\b`, "i"),
  new RegExp(
    String.raw`(?:npx\s+)?\bgcloud\b${OPT}\s+(?:functions|run|app)${OPT}\s+deploy\b`,
    "i"
  ),
  // `--force` only in a DEPLOY context — not a tech-debt note like "`--force`
  // delete an orphan index". A forced deploy necessarily names the verb.
  new RegExp(String.raw`(?:firebase|gcloud)\b[^\n]*\bdeploy\b[^\n]*--force`, "i"),
];

/** Joins shell line-continuations so a split command reads as one line. */
const normalise = (text) => text.replace(/\\[ \t]*\r?\n[ \t]*/g, " ");

/** Recursively lists files under a root, or [] if it does not exist. */
function walk(root, keep) {
  const out = [];
  const rec = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) rec(abs);
      else if (keep(abs)) out.push(abs);
    }
  };
  rec(root);
  return out;
}

/**
 * The step-3 contract quotes the L9 forms (`npx firebase-tools deploy`,
 * `node …firebase.js deploy`) in order to forbid them, as the test files do.
 * Governance requires a new freeze by André for any change to the contract
 * (its Statut line); this suite does not enforce that, it only pins the lines
 * that quote an L9 form. Narrow exemption: ONLY these two L9 patterns, ONLY in
 * this file (exact path), ONLY on lines equal to a pinned quote below; every
 * other pattern applies to the whole contract, and the two L9 patterns apply to
 * the rest of it. A duplicate of a pinned line is blanked too, but the
 * occurrence pin (test "the frozen contract's L9 exemption…") refuses it.
 */
const L9_PATTERNS = new Set([DEPLOY_PATTERNS[1], DEPLOY_PATTERNS[2]]);
const SPEC_QUOTING_L9 = path.join(REPO, "docs", "release", "CONTRACT_STEP3_DEPLOY_GHA.md");
/**
 * The lines of the contract (after `normalise`) that quote an L9 form, pinned
 * by their exact TEXT, in order — not by their line numbers. A number pin broke
 * the build on every amendment written above the quote (the D13 row moved it
 * from 111 to 112, text unchanged), and it accepted the quote line edited in
 * place to carry a real command, since the number stayed the same.
 */
const L9_CONTRACT_QUOTES = [
  "- **L9 — Surface** : `deploySurface.test.mjs` étendu à `.github/workflows/` et `scripts/` ; motifs élargis (`npx firebase-tools deploy`, `node …firebase.js deploy`, `functions:delete`) ; le test « invocation plantée visant la production » est **réécrit** : seule `scripts/deploy.mjs` peut cibler `mediexchange`, via le profil.",
];

/** Every line of an already-normalised text that quotes an L9 form, in order. */
const l9QuotingLines = (text) =>
  text.split(/\r?\n/).filter((line) => [...L9_PATTERNS].some((rx) => rx.test(line)));

/**
 * The text with every pinned quote line blanked, so the L9 patterns still run
 * on the rest. Blanking (not skipping) matters: `\s+` in the L9 patterns spans
 * newlines, and Markdown renders a code span broken over two lines as one
 * copyable command, so an L9 form split across lines anywhere else in the
 * contract must still be an offender. An edited quote no longer equals its pin
 * and is not blanked: if it still carries an L9 form the guard itself catches
 * it; if the edit dropped the L9 forms, the occurrence pin catches it.
 */
const withoutL9Quotes = (text) =>
  text.split(/\r?\n/).map((line) => (L9_CONTRACT_QUOTES.includes(line) ? "" : line)).join("\n");

/** The direct-deploy patterns an already-normalised document text carries. */
const offendersInText = (f, text) => {
  const l9Scope = f === SPEC_QUOTING_L9 ? withoutL9Quotes(text) : text;
  return DEPLOY_PATTERNS
    .filter((rx) => rx.test(L9_PATTERNS.has(rx) ? l9Scope : text))
    .map((rx) => `${path.relative(REPO, f)} :: ${rx}`);
};

const offendersIn = (files) => files.flatMap((f) => offendersInText(f, normalise(fs.readFileSync(f, "utf8"))));

// ---------------------------------------------------------------------------

describe("REQ-DEP-SURFACE-01 — no active agent can deploy", () => {
  const AGENTS = path.join(REPO, ".claude", "agents");

  test("no active agent declares the firebase or gcloud tool", () => {
    // The capability itself is the surface: an agent that CAN reach the CLI is
    // one prompt-injection away from deploying, whatever its body says.
    const offenders = [];
    for (const f of walk(AGENTS, (p) => p.endsWith(".md"))) {
      const toolsLine = (fs.readFileSync(f, "utf8").match(/^tools:.*$/m) ?? [""])[0];
      if (/\bfirebase\b/.test(toolsLine) || /\bgcloud\b/.test(toolsLine)) {
        offenders.push(`${path.relative(REPO, f)}: ${toolsLine.trim()}`);
      }
    }
    assert.deepEqual(offenders, [], "an active agent still has firebase/gcloud in tools");
  });

  test("no active agent body contains a direct deployment command", () => {
    assert.deepEqual(offendersIn(walk(AGENTS, (p) => p.endsWith(".md"))), []);
  });

  test("the deployer agent is gone from .claude/agents and archived", () => {
    assert.equal(
      fs.existsSync(path.join(AGENTS, "pharmapp-deployer.md")),
      false,
      "the deployer agent is still loadable"
    );
    assert.ok(
      fs.existsSync(path.join(REPO, "docs", "archive", "pharmapp-deployer-AGENT-ARCHIVED.md")),
      "the archived deployer is missing"
    );
  });
});

/**
 * EVERY Markdown file in the repository, minus explicit exemptions.
 *
 * Scoping this to `docs/**` + `CLAUDE.md` was a real hole: the root
 * `README.md` and `pharmapp_unified/README.md` both document deployment and
 * both sat outside it. Discovery is now repo-wide and the exemptions are
 * stated, so a dangerous command in any other Markdown is caught.
 */
/**
 * Not documents at all — never discovered, never exempted-with-banner.
 *
 * Every entry matches a PATH COMPONENT, never a bare substring. `/node_modules/`
 * without the separators would also swallow an active document merely NAMED
 * after it — `docs/node_modules_migration_notes.md` — which would then be
 * neither scanned nor subject to the banner rule: invisible, not exempted.
 * This is the strictest of the three categories, so it must be the tightest.
 */
const NOT_DOCUMENTS = [
  /[\\/]node_modules[\\/]/,
  // Agent worktrees are separate checkouts of the repository (another branch);
  // their files are not this checkout's documents.
  /[\\/]\.claude[\\/]worktrees[\\/]/,
  /[\\/]\.git[\\/]/,
  /[\\/]\.dart_tool[\\/]/,
  /[\\/]build[\\/]/,
];

/**
 * Named exemptions: historical records allowed to KEEP a forbidden command,
 * on the condition — enforced below — that they carry an explicit
 * non-executable banner.
 *
 * `flutter-backup/` is deliberately NOT here any more: its `.txt` restoration
 * guides prescribed rules and functions deployments without an explicit
 * project, and presented themselves as procedures to follow. They are now
 * bannered like any other archive.
 */
const EXEMPT = [
  /[\\/]docs[\\/]archive[\\/]/, // archives keep the history, under banners
  /[\\/]docs[\\/]adr[\\/]/, // the ADR records what was removed
  /[\\/]CLAUDE-ARCHIVE\.md$/, // declared archive, referenced from active docs
  // Path component, not substring — same reason as NOT_DOCUMENTS above. A bare
  // /flutter-backup/ would also exempt an active `docs/flutter-backup-plan.md`,
  // downgrading it from "must not contain a command" to "must carry a banner".
  /[\\/]flutter-backup[\\/]/, // historical restoration snapshot — banner required
  /[\\/]\.claude[\\/]agents[\\/]/, // agents are checked separately, above
];

/**
 * Documentation is not only Markdown. Restoration guides live in `.txt`, and
 * a `firebase deploy` is exactly as copyable there.
 */
const isDoc = (p) => /\.(md|txt)$/i.test(p);
const allDocs = () => walk(REPO, (p) => isDoc(p) && !NOT_DOCUMENTS.some((rx) => rx.test(p)));
const activeDocs = () => allDocs().filter((p) => !EXEMPT.some((rx) => rx.test(p)));

/** The phrase every non-executable banner must carry. */
const BANNER_MARKER = /NE PAS EXÉCUTER/;

describe("REQ-DEP-SURFACE-01 — no active document carries a direct deployment", () => {
  test("discovery reaches every documentation root, not just docs/", () => {
    const docs = activeDocs().map((p) => path.relative(REPO, p));
    for (const known of [
      "CLAUDE.md",
      "README.md", // was outside the old scan
      path.join("pharmapp_unified", "README.md"), // modified by this lot, was outside
      path.join("docs", "release", "STAGING_WORKFLOW.md"),
    ]) {
      assert.ok(docs.includes(known), `discovery missed ${known}`);
    }
    assert.ok(docs.length > 20, `implausibly few documents discovered: ${docs.length}`);
  });

  test("no active document contains a literal direct-deploy command", () => {
    assert.deepEqual(offendersIn(activeDocs()), [], "an active document still carries a direct deployment");
  });

  test("the frozen contract's L9 exemption is real and narrow", () => {
    const text = normalise(fs.readFileSync(SPEC_QUOTING_L9, "utf8"));
    // Not vacuous: the contract really quotes the L9 forms.
    assert.ok([...L9_PATTERNS].some((rx) => rx.test(text)), "the contract no longer quotes L9 forms; drop the exemption");
    // Narrow: the two exempted patterns are exactly the npx / node forms.
    assert.ok([...L9_PATTERNS].every((rx) => /firebase-tools|node/.test(rx.source)));
    // Narrow by OCCURRENCE, not only by pattern (architect review MINEUR 5):
    // the exemption covers the quote lines pinned in L9_CONTRACT_QUOTES, and
    // no more. A one-line L9 quote added to the contract (e.g. a real
    // `npx firebase-tools deploy … --project=<prod>`), a removed one, or a
    // quote line edited in place, changes this list.
    assert.deepEqual(
      l9QuotingLines(text),
      L9_CONTRACT_QUOTES,
      "the contract's L9 quotes changed: re-freeze (update L9_CONTRACT_QUOTES) or drop the exemption"
    );
    // The guard itself finds nothing in the real contract: no false positive
    // from blanking the pinned lines.
    assert.deepEqual(offendersIn([SPEC_QUOTING_L9]), []);
  });

  test("planted: the L9 pin follows the quote's text, not its position", () => {
    const text = normalise(fs.readFileSync(SPEC_QUOTING_L9, "utf8"));
    assert.equal(L9_CONTRACT_QUOTES.length, 1, "this test plants around exactly one frozen quote");
    const [quote] = L9_CONTRACT_QUOTES;
    assert.ok(text.includes(quote), "the pinned quote is not in the contract");
    // An amendment above the quote (a new decision row) moves it down: still
    // the frozen quote, still accepted.
    const amended = "| D99 | planted amendment |\n| D98 | another |\n" + text;
    assert.deepEqual(l9QuotingLines(amended), L9_CONTRACT_QUOTES);
    // The quote edited in place to carry a real command: refused.
    const editedLine = `${quote} \`npx firebase-tools deploy --only functions\``;
    assert.deepEqual(l9QuotingLines(text.replace(quote, editedLine)), [editedLine]);
    // A second line quoting an L9 form, even far below: refused.
    const addedLine = "`node node_modules/firebase-tools/lib/bin/firebase.js deploy`";
    assert.deepEqual(l9QuotingLines(`${text}\n${addedLine}\n`), [quote, addedLine]);
    // The same kind of command split by a line continuation: refused too.
    const split = normalise(`${text}\nnpx firebase-tools \\\n  deploy --only functions\n`);
    assert.deepEqual(l9QuotingLines(split), [quote, "npx firebase-tools  deploy --only functions"]);
    // The quote removed: refused (the exemption would then be vacuous).
    assert.deepEqual(l9QuotingLines(text.replace(quote, "- **L9** : removed")), []);
  });

  test("planted: the contract exemption is its pinned lines, the two L9 patterns, that file only", () => {
    const text = normalise(fs.readFileSync(SPEC_QUOTING_L9, "utf8"));
    const [quote] = L9_CONTRACT_QUOTES;
    const flag = (f, i) => `${path.relative(REPO, f)} :: ${DEPLOY_PATTERNS[i]}`;
    // The real contract, pinned quote included: clean.
    assert.deepEqual(offendersInText(SPEC_QUOTING_L9, text), []);
    // An L9 form broken over two lines with no continuation: Markdown renders
    // a code span broken this way as ONE copyable command (review F1).
    const npxSplit = `${text}\nPour livrer : \`npx firebase-tools\ndeploy --only functions --project=demo-x\`.\n`;
    assert.deepEqual(offendersInText(SPEC_QUOTING_L9, npxSplit), [flag(SPEC_QUOTING_L9, 1)]);
    const nodeSplit = `${text}\n\`node node_modules/firebase-tools/lib/bin/firebase.js\n--project=demo-x deploy --only hosting\`\n`;
    assert.deepEqual(offendersInText(SPEC_QUOTING_L9, nodeSplit), [flag(SPEC_QUOTING_L9, 2)]);
    // The quote edited in place: no longer equal to its pin, so the guard
    // itself flags both L9 forms the line quotes.
    const edited = text.replace(quote, `${quote} \`npx firebase-tools deploy --only functions\``);
    assert.deepEqual(offendersInText(SPEC_QUOTING_L9, edited), [flag(SPEC_QUOTING_L9, 1), flag(SPEC_QUOTING_L9, 2)]);
    // Only the two L9 patterns are exempted: any other form in the contract is
    // an offender (review F2, mutant exempting the contract from everything).
    assert.deepEqual(offendersInText(SPEC_QUOTING_L9, `${text}\nfirebase deploy --only functions\n`), [flag(SPEC_QUOTING_L9, 0)]);
    // Only that file: the very same quote in any other document is an
    // offender (review F2, mutant exempting the L9 patterns everywhere).
    const other = path.join(REPO, "docs", "release", "_other_doc_never_written.md");
    assert.deepEqual(offendersInText(other, quote), [flag(other, 1), flag(other, 2)]);
    // Exact path, not file name: a copy of the contract in another folder is
    // not exempt (round-2 review MN-1, mutant comparing basenames).
    const sameName = path.join(REPO, "docs", path.basename(SPEC_QUOTING_L9));
    assert.notEqual(sameName, SPEC_QUOTING_L9);
    assert.deepEqual(offendersInText(sameName, quote), [flag(sameName, 1), flag(sameName, 2)]);
  });

  test("the archive is exempt and still holds the history", () => {
    // Proves the exemption is real: the archived deployer keeps its old
    // commands, and the guard does not fail on them.
    const archived = path.join(REPO, "docs", "archive", "pharmapp-deployer-AGENT-ARCHIVED.md");
    assert.match(fs.readFileSync(archived, "utf8"), /firebase deploy/);
    assert.deepEqual(offendersIn(activeDocs()), []); // still green despite the archive
  });

  test("exclusions match a path COMPONENT, not a name that merely contains it", () => {
    // `docs/node_modules_migration_notes.md` is an active document. A
    // substring exclusion would make it invisible: not scanned as active, and
    // not subject to the banner rule either — the worst of both categories.
    const planted = path.join(REPO, "docs", "node_modules_migration_notes.md");
    const plantedExempt = path.join(REPO, "docs", "flutter-backup-plan.md");
    fs.writeFileSync(planted, "# notes\n\nfirebase deploy --only functions\n");
    fs.writeFileSync(plantedExempt, "# plan\n\nfirebase deploy --only hosting\n");
    try {
      const active = activeDocs().map((p) => path.relative(REPO, p));
      assert.ok(
        active.includes(path.join("docs", "node_modules_migration_notes.md")),
        "a document merely NAMED node_modules was excluded from the scan"
      );
      assert.ok(
        active.includes(path.join("docs", "flutter-backup-plan.md")),
        "a document merely NAMED flutter-backup was wrongly exempted"
      );
      const offenders = offendersIn(activeDocs());
      assert.ok(offenders.some((o) => o.includes("node_modules_migration_notes")));
      assert.ok(offenders.some((o) => o.includes("flutter-backup-plan")));
    } finally {
      fs.rmSync(planted, { force: true });
      fs.rmSync(plantedExempt, { force: true });
    }
  });

  test("the real node_modules directory is still excluded", () => {
    // Tightening the boundary must not start dragging dependency trees in.
    const all = allDocs().map((p) => path.relative(REPO, p));
    const inDeps = all.filter((p) => p.split(path.sep).includes("node_modules"));
    assert.deepEqual(inDeps, [], `dependency documents were pulled into the scan: ${inDeps.length}`);
    assert.ok(all.length > 100, `implausibly few documents discovered: ${all.length}`);
  });

  test("discovery covers .txt as well as .md", () => {
    // Restoration guides live in .txt, and a copyable deployment is just as
    // dangerous there. Scanning Markdown only left them invisible.
    const all = allDocs().map((p) => path.relative(REPO, p));
    assert.ok(
      all.some((p) => p.endsWith(".txt")),
      "no .txt file discovered — the scan is Markdown-only again"
    );
    assert.ok(
      all.includes(path.join("flutter-backup", "FLUTTER_BACKUP_SUMMARY.txt")),
      "flutter-backup is no longer being discovered at all"
    );
  });
});

describe("REQ-DOC-BANNER — an exempted file keeping a forbidden command must say so", () => {
  /**
   * The exemption is a privilege, not a blind spot. A file allowed to retain a
   * `firebase deploy` must state, in its own opening lines, that it is not to
   * be executed — otherwise a reader meets a copyable production command with
   * nothing telling them it is forbidden. That was exactly the state of the
   * flutter-backup restoration guides and of CLAUDE-ARCHIVE.md.
   */
  const exemptedDocs = () => allDocs().filter((p) => EXEMPT.some((rx) => rx.test(p)));

  test("every exempted file that still carries a forbidden command has the banner", () => {
    const offenders = [];
    for (const f of exemptedDocs()) {
      const text = normalise(fs.readFileSync(f, "utf8"));
      const carries = DEPLOY_PATTERNS.some((rx) => rx.test(text));
      if (!carries) continue; // nothing forbidden inside: no banner owed
      // The banner must be at the TOP, not buried somewhere in the body.
      if (!BANNER_MARKER.test(text.slice(0, 2000))) {
        offenders.push(path.relative(REPO, f));
      }
    }
    assert.deepEqual(offenders, [], "an exempted file hides a forbidden command with no banner");
  });

  test("the check is meaningful — some exempted files really do carry commands", () => {
    // Without this, the test above would pass vacuously if discovery broke.
    const carrying = exemptedDocs().filter((f) => {
      const t = normalise(fs.readFileSync(f, "utf8"));
      return DEPLOY_PATTERNS.some((rx) => rx.test(t));
    });
    assert.ok(carrying.length >= 5, `only ${carrying.length} exempted files carry commands`);
    const rels = carrying.map((p) => path.relative(REPO, p));
    assert.ok(rels.includes("CLAUDE-ARCHIVE.md"));
    assert.ok(rels.some((p) => p.includes("flutter-backup")));
  });

  test("a planted exempted file without a banner is caught", () => {
    const planted = path.join(REPO, "docs", "archive", "_banner_probe_tmp.md");
    fs.writeFileSync(planted, "# probe\n\nfirebase deploy --only functions\n");
    try {
      const offenders = [];
      for (const f of exemptedDocs()) {
        const text = normalise(fs.readFileSync(f, "utf8"));
        if (!DEPLOY_PATTERNS.some((rx) => rx.test(text))) continue;
        if (!BANNER_MARKER.test(text.slice(0, 2000))) offenders.push(path.relative(REPO, f));
      }
      assert.ok(
        offenders.some((o) => o.includes("_banner_probe_tmp")),
        `an unbannered archive escaped the check; offenders: ${JSON.stringify(offenders)}`
      );
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });
});

describe("REQ-DEP-SURFACE-01 — the guard catches a newly added surface", () => {
  test("an active doc planted with a deploy command is detected, then cleaned up", () => {
    const planted = path.join(REPO, "docs", "release", "_surface_probe_tmp.md");
    fs.writeFileSync(planted, "# probe\n\nfirebase deploy --only functions --project=mediexchange\n");
    try {
      const docs = walk(path.join(REPO, "docs"), (p) => p.endsWith(".md")).filter(
        (p) => !p.includes(`${path.sep}archive${path.sep}`) && !p.includes(`${path.sep}adr${path.sep}`)
      );
      const offenders = offendersIn(docs);
      assert.ok(
        offenders.some((o) => o.includes("_surface_probe_tmp.md")),
        `dynamic discovery missed the planted document; offenders: ${JSON.stringify(offenders)}`
      );
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });

  test("an active agent planted with the firebase tool is detected, then cleaned up", () => {
    const planted = path.join(REPO, ".claude", "agents", "_probe_agent_tmp.md");
    fs.writeFileSync(planted, "---\nname: probe\ntools: git, firebase\n---\n\nbody\n");
    try {
      const toolsLines = walk(path.join(REPO, ".claude", "agents"), (p) => p.endsWith(".md")).map((f) => ({
        f,
        line: (fs.readFileSync(f, "utf8").match(/^tools:.*$/m) ?? [""])[0],
      }));
      const caught = toolsLines.some((x) => x.f.includes("_probe_agent_tmp") && /\bfirebase\b/.test(x.line));
      assert.ok(caught, "dynamic discovery missed the planted agent");
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });
});

describe("REQ-PROJECT-EXPLICIT-01 — every quoted deploy invocation names its project", () => {
  /**
   * Finds each `npm run deploy …` invocation (and the retired
   * `deploy:staging` spelling, still quoted by docs until step-3 §8.6) in the
   * active docs and returns its arguments. A doc could otherwise introduce an
   * invocation with no project, or an unknown one, and stay green.
   */
  const invocations = () => {
    const found = [];
    for (const f of activeDocs()) {
      const text = normalise(fs.readFileSync(f, "utf8"));
      for (const m of text.matchAll(/npm run deploy(?::staging)?(?![\w:-])([^\n`]*)/g)) {
        found.push({ file: path.relative(REPO, f), args: m[1].trim() });
      }
    }
    return found;
  };

  test("the canonical invocation appears and is discovered", () => {
    const all = invocations();
    assert.ok(all.length > 0, "no preflight invocation found in the active documentation");
    assert.ok(
      all.some((i) => i.file === "CLAUDE.md"),
      "CLAUDE.md no longer documents the sanctioned command"
    );
  });

  /** Offences of one documented invocation; [] when it is well-formed. */
  const offencesOf = ({ file, args }) => {
    // A bare `npm run deploy` with no arguments is a reference in prose.
    if (args === "" || args.startsWith("`") || args.startsWith("--release-lock")) return [];
    // A syntax template (`-- <phase> --project=<id>`) is not a runnable command.
    // Only a WHOLE template is skipped (architect review MINEUR 5): a real
    // invocation carrying a stray `<word>` elsewhere is still checked.
    if (/^--\s+<phase>(?:\s+--project=(?:<id>|…))?\s*$/.test(args.trim())) return [];
    const out = [];
    const projects = [...args.matchAll(/--project=([\w-]+)/g)].map((m) => m[1]);
    const phases = [...args.matchAll(/(?:^|\s)(preflight|expand|recette|contract|verify)(?=\s|$)/g)].map((m) => m[1]);
    if (!/(^|\s)--\s+(?:preflight|expand|recette|contract|verify)(\s|$)/.test(args)) {
      out.push(`${file}: phase is not supported → "${args}"`);
    }
    if (phases.length !== 1) out.push(`${file}: expected exactly one phase → "${args}"`);
    if (projects.length !== 1) {
      out.push(`${file}: expected exactly one --project, got ${projects.length} → "${args}"`);
    } else {
      const profile = profileForProject(projects[0]);
      if (!profile) out.push(`${file}: targets ${projects[0]}, which has no deployment profile`);
      else if (phases.length === 1 && !profile.phases.includes(phases[0])) {
        out.push(`${file}: phase ${phases[0]} does not exist for profile ${profile.name}`);
      }
    }
    return out;
  };

  test("each invocation names a supported phase and exactly one profiled project", () => {
    const offenders = invocations().flatMap(offencesOf);
    assert.deepEqual(offenders, [], "a documented deploy invocation is unsafe");
  });

  test("a planted invocation without a project is caught", () => {
    const planted = path.join(REPO, "docs", "release", "_preflight_probe_tmp.md");
    fs.writeFileSync(planted, "# probe\n\n    npm run deploy -- preflight\n");
    try {
      const bad = invocations().filter((i) => i.file.includes("_preflight_probe_tmp"));
      assert.equal(bad.length, 1, "discovery missed the planted invocation");
      assert.ok(offencesOf(bad[0]).some((o) => /exactly one --project/.test(o)));
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });

  test("a planted invocation targeting an unprofiled project is caught", () => {
    const planted = path.join(REPO, "docs", "release", "_preflight_unknown_probe_tmp.md");
    fs.writeFileSync(planted, "    npm run deploy -- preflight --project=nowastemed\n");
    try {
      const bad = invocations().find((i) => i.file.includes("_preflight_unknown_probe_tmp"));
      assert.ok(bad, "discovery missed the planted invocation");
      assert.ok(offencesOf(bad).some((o) => /no deployment profile/.test(o)));
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });
});

/**
 * L9 — the code surfaces that run deployments: `.github/workflows/` and
 * `scripts/`. Executable files only; the tests themselves quote the
 * forbidden forms in order to forbid them.
 */
const CODE_ROOTS = [path.join(REPO, ".github", "workflows"), path.join(REPO, "scripts")];
const isExecutable = (p) => /\.(?:m?js|cjs|ts|sh|ps1|bat|cmd|ya?ml)$/i.test(p) && !/\.test\.m?js$/i.test(p);
const codeFiles = () => CODE_ROOTS.flatMap((root) => walk(root, isExecutable));
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/^\s*(?:#|::|REM\b).*$/gim, "");

/** The production project id as a whole identifier, never as a prefix of the staging id. */
const PROD_ID = PROFILES.prod.projectId;
const mentionsProd = (text) => new RegExp(String.raw`(^|[^A-Za-z0-9-])${PROD_ID}([^A-Za-z0-9-]|$)`).test(text);

/** The only file allowed to name the production project: the versioned profile. */
const PROD_ID_OWNER = path.join(REPO, "scripts", "deployProfiles.mjs");

/**
 * Architect review MINEUR 5: the shell-string patterns do not see a CLI call
 * built as an argument ARRAY (`runFirebase(cli, ["deploy", …])`) nor a prod
 * target reached through the profile object. Only the deployer may do either.
 * Still a guard against mistakes; the boundary is WIF (§4).
 */
const DEPLOYER = path.join(REPO, "scripts", "deploy.mjs");
const ARRAY_MUTATION = /\[\s*(["'`])(?:deploy|functions:delete|hosting:channel:deploy)\1/;
const PROD_PROFILE_REF = /\bPROFILES\s*(?:\.\s*prod\b|\[\s*(["'`])prod\1\s*\])/;

/**
 * L3: deploy.yml's `project` input is a `choice` (REQ-3-GHA-10), so it must
 * list the production id. Exactly ONE option line may name it; any other
 * mention in deploy.yml (an environment expression, a hard-coded --project)
 * is still an offence.
 */
const DEPLOY_WORKFLOW = path.join(REPO, ".github", "workflows", "deploy.yml");
const PROD_CHOICE_OPTION = new RegExp(String.raw`^[ \t]*-[ \t]+${PROD_ID}[ \t]*$`, "m");
const withoutProdChoice = (f, text) => (f === DEPLOY_WORKFLOW ? text.replace(PROD_CHOICE_OPTION, "") : text);

const codeOffenders = (files) => {
  const bad = [];
  for (const f of files) {
    const text = withoutProdChoice(f, normalise(stripComments(fs.readFileSync(f, "utf8"))));
    const rel = path.relative(REPO, f);
    for (const rx of DEPLOY_PATTERNS) if (rx.test(text)) bad.push(`${rel} :: ${rx}`);
    if (f !== PROD_ID_OWNER && mentionsProd(text)) bad.push(`${rel} :: names ${PROD_ID}`);
    if (f !== DEPLOYER && ARRAY_MUTATION.test(text)) bad.push(`${rel} :: mutating Firebase command as an argument array`);
    if (f !== DEPLOYER && f !== PROD_ID_OWNER && PROD_PROFILE_REF.test(text)) bad.push(`${rel} :: reaches the prod profile`);
  }
  return bad;
};

/**
 * REQ-3-GHA-10: a dispatch input interpolated into a shell line is command
 * injection. Also through `env.` (deploy.yml copies the free-text `sha` input
 * into the workflow env) and inside any expression, e.g. format() (review L3,
 * MINEUR D). A shell line reads `"$VAR"`, never `${{ … }}` of these.
 */
const INPUT_INTERPOLATION = /\$\{\{(?:(?!\}\}).)*?\b(?:inputs\.|github\.event\.inputs\.|env\.)/;

function inputInjections(file) {
  const bad = [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  let inRun = false;
  let runIndent = -1;
  lines.forEach((line, i) => {
    const indent = line.match(/^\s*/)[0].length;
    const runStart = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(line);
    if (runStart) {
      inRun = true;
      runIndent = runStart[1].length;
      if (INPUT_INTERPOLATION.test(runStart[2])) bad.push(`${path.basename(file)}:${i + 1}`);
      return;
    }
    if (inRun && line.trim() !== "" && indent <= runIndent) inRun = false;
    if (inRun && INPUT_INTERPOLATION.test(line)) bad.push(`${path.basename(file)}:${i + 1}`);
  });
  return bad;
}

describe("L9 — workflows and scripts cannot deploy outside the gate", () => {
  test("discovery reaches both code roots", () => {
    const rels = codeFiles().map((p) => path.relative(REPO, p));
    assert.ok(rels.includes(path.join(".github", "workflows", "ci.yml")), "ci.yml not discovered");
    assert.ok(rels.includes(path.join("scripts", "deploy.mjs")), "scripts/deploy.mjs not discovered");
    assert.ok(rels.includes(path.join("scripts", "deployProfiles.mjs")), "the profile file not discovered");
  });

  test("no workflow or script carries a direct deployment, deletion or the production id", () => {
    assert.deepEqual(codeOffenders(codeFiles()), [], "a code surface bypasses the gate");
  });

  test("only the versioned profile names the production project", () => {
    // The rewritten 'planted production invocation' guard (contract L9):
    // anything targeting prod goes through scripts/deploy.mjs and the profile.
    assert.ok(mentionsProd(fs.readFileSync(PROD_ID_OWNER, "utf8")), "the profile no longer names prod: guard is vacuous");
    assert.equal(mentionsProd("projectId: \"mediexchange-staging\""), false, "the staging id was mistaken for prod");
  });

  test("L3: deploy.yml names production once, as a choice option, and nowhere else", () => {
    const text = normalise(stripComments(fs.readFileSync(DEPLOY_WORKFLOW, "utf8")));
    assert.ok(PROD_CHOICE_OPTION.test(text), "deploy.yml does not offer the prod project: the exemption is vacuous");
    assert.equal(mentionsProd(withoutProdChoice(DEPLOY_WORKFLOW, text)), false);
    // A second mention (here, an environment chosen by naming prod) is caught.
    const planted = text + "\n    environment: ${{ inputs.project == '" + PROD_ID + "' && 'production' }}\n";
    assert.equal(mentionsProd(withoutProdChoice(DEPLOY_WORKFLOW, planted)), true);
    // The exemption is deploy.yml's alone.
    assert.equal(mentionsProd(withoutProdChoice(path.join(REPO, ".github", "workflows", "ci.yml"), text)), true);
  });

  test("REQ-3-GHA-10: no workflow interpolates a dispatch input into a run line", () => {
    const bad = walk(CODE_ROOTS[0], (p) => /\.ya?ml$/i.test(p)).flatMap(inputInjections);
    assert.deepEqual(bad, [], "a workflow input reaches a shell line");
  });

  test("a planted workflow invoking the CLI directly is caught (P9)", () => {
    const planted = path.join(REPO, ".github", "workflows", "_surface_probe_tmp.yml");
    fs.writeFileSync(planted, "jobs:\n  x:\n    steps:\n      - run: npx firebase-tools deploy --only functions --project=mediexchange-staging\n");
    try {
      const offenders = codeOffenders(codeFiles());
      assert.ok(offenders.some((o) => o.includes("_surface_probe_tmp.yml")), `planted workflow escaped: ${JSON.stringify(offenders)}`);
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });

  test("a planted workflow interpolating an input into run is caught (P9)", () => {
    const planted = path.join(REPO, ".github", "workflows", "_inject_probe_tmp.yml");
    fs.writeFileSync(planted, [
      "jobs:", "  x:", "    steps:",
      "      - run: echo ok", "      - run: |", "          echo start",
      "          npm run deploy -- ${{ inputs.phase }} --project=x",
      "      - name: safe", "        env:", "          PHASE: ${{ inputs.phase }}",
      "        run: npm run deploy -- \"$PHASE\"",
      "      - run: echo \"${{ env.PHARMAPP_DEPLOY_SHA }}\"",
      "      - run: echo ${{ format('{0}', inputs.sha) }}", "",
    ].join("\n"));
    try {
      const bad = inputInjections(planted);
      assert.deepEqual(bad, ["_inject_probe_tmp.yml:7", "_inject_probe_tmp.yml:12", "_inject_probe_tmp.yml:13"],
        "the injections (and only they) must be reported");
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });

  test("a planted script naming production or deleting a Function is caught", () => {
    const planted = path.join(REPO, "scripts", "_prod_probe_tmp.mjs");
    fs.writeFileSync(planted, 'run(["--project", "mediexchange"]);\nrun("node tools/deploy/node_modules/firebase-tools/lib/bin/firebase.js functions:delete fn");\n');
    try {
      const offenders = codeOffenders(codeFiles()).filter((o) => o.includes("_prod_probe_tmp"));
      assert.ok(offenders.some((o) => /names mediexchange/.test(o)), "prod id escaped");
      assert.ok(offenders.some((o) => /functions:delete/.test(o)), "functions:delete via firebase.js escaped");
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });

  test("a planted script building the CLI call as an array, or reaching the prod profile, is caught", () => {
    // The reviewer's bypass: no shell string, no literal prod id.
    const planted = path.join(REPO, "scripts", "_array_probe_tmp.mjs");
    fs.writeFileSync(planted,
      'import { PROFILES } from "./deployProfiles.mjs";\n' +
      'await runFirebase(cli, ["deploy", "--only", "functions", "--project", PROFILES.prod.projectId]);\n' +
      "await runFirebase(cli, ['functions:delete', 'x']);\n");
    try {
      const offenders = codeOffenders(codeFiles()).filter((o) => o.includes("_array_probe_tmp"));
      assert.ok(offenders.some((o) => /argument array/.test(o)), "array-form deploy escaped");
      assert.ok(offenders.some((o) => /prod profile/.test(o)), "PROFILES.prod escaped");
    } finally {
      fs.rmSync(planted, { force: true });
    }
    // And the probe is gone: the real tree stays clean.
    assert.deepEqual(codeOffenders(codeFiles()), []);
  });
});

describe("REQ-DEP-SURFACE-01 — evasive command forms are still caught", () => {
  const caught = (text) => {
    const t = normalise(text);
    return DEPLOY_PATTERNS.some((rx) => rx.test(t));
  };

  test("an option placed BEFORE the verb is caught", () => {
    assert.ok(caught("firebase --project=mediexchange deploy --only functions"));
    assert.ok(caught("gcloud --project=mediexchange functions deploy fn"));
  });

  test("an npx prefix is caught", () => {
    assert.ok(caught("npx firebase deploy --only functions"));
  });

  test("a command split over lines with a continuation is caught", () => {
    assert.ok(caught("firebase \\\n  deploy --only functions"));
    assert.ok(caught("firebase \\\n  --project=x \\\n  deploy"));
  });

  test("a forced deploy is caught", () => {
    assert.ok(caught("firebase deploy --only functions --force"));
  });

  test("innocent text is NOT caught — the guard must not cry wolf", () => {
    // Prose about deployment, a tech-debt `--force` note, and unrelated
    // Firebase verbs must all pass, or the guard gets disabled by attrition.
    assert.equal(caught("Deployments go through the single supported entry point."), false);
    assert.equal(caught("décider re-add source ou `--force` delete"), false);
    assert.equal(caught("firebase apps:sdkconfig web --project=mediexchange-staging"), false);
    assert.equal(caught("npm run deploy -- preflight --project=mediexchange-staging"), false);
  });

  test("L9: the CLI reached by package name or entry point is caught", () => {
    assert.ok(caught("npx firebase-tools deploy --only hosting"));
    assert.ok(caught("npx firebase-tools --project=x functions:delete fn --force"));
    assert.ok(caught("node tools/deploy/node_modules/firebase-tools/lib/bin/firebase.js deploy --only functions"));
    assert.ok(caught("firebase functions:delete legacyFn --region europe-west1"));
    assert.equal(caught("firebase functions:list --project=mediexchange-staging --json"), false);
  });

  test("a planted .txt with a dangerous instruction is caught", () => {
    // The blind spot that closed this lot: `flutter-backup/*.txt` prescribed
    // rules and functions deployments without an explicit project, and the
    // Markdown-only scan never saw them.
    const planted = path.join(REPO, "docs", "release", "_txt_probe_tmp.txt");
    fs.writeFileSync(planted, "RESTORE STEPS\n\n  firebase deploy --only firestore:rules\n");
    try {
      const offenders = offendersIn(activeDocs());
      assert.ok(
        offenders.some((o) => o.includes("_txt_probe_tmp.txt")),
        `a .txt instruction escaped the guard; offenders: ${JSON.stringify(offenders)}`
      );
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });

  test("a planted document using an evasive form is caught end to end", () => {
    const planted = path.join(REPO, "docs", "release", "_evasive_probe_tmp.md");
    fs.writeFileSync(planted, "```bash\nnpx firebase \\\n  --project=mediexchange \\\n  deploy --only functions\n```\n");
    try {
      const offenders = offendersIn(activeDocs());
      assert.ok(
        offenders.some((o) => o.includes("_evasive_probe_tmp")),
        `evasive form escaped the guard; offenders: ${JSON.stringify(offenders)}`
      );
    } finally {
      fs.rmSync(planted, { force: true });
    }
  });
});
