#!/usr/bin/env node
// Smoke test for bin/scan.mjs (the filesystem CLI). Complements the
// browser-path UI smoke (ui_smoke.mjs) and the engine parity check
// (parity_compare.py) -- this proves the Node/filesystem entrypoint wires
// the same engine correctly: known-corpus findings, include/exclude
// override, allowlist suppression, and a clean-directory PASS/exit-code
// path. The allowlist numbers below (14 -> 9 active, 5 suppressed) were
// re-measured against the canonical wrg_devguard.cli _apply_allowlist()
// with the identical rule set on 2026-07-29 -- exact match, including
// which 5 findings get suppressed and that the 9 survivors are all ERROR.
//
// Usage: node scripts/cli_smoke.mjs   (exit 0 = pass)
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { runScan, loadAllowlist, parseArgs, assertScanRoot } from "../bin/scan.mjs";
import { lineCol, reportToSarif, scanFilesDetailed, findingMatchesRule, matchAny } from "../scan.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "..", "fixtures");
const CLEAN_DIR = join(HERE, "..", "bin"); // no secrets in the CLI source itself

const checks = {};

const full = runScan({ root: FIXTURES });
checks["full fixtures scan finds 14"] = full.summary.total_findings === 14;
checks["full fixtures scan: 10 error"] = full.summary.error === 10;
checks["full fixtures scan: 4 warning"] = full.summary.warning === 4;
checks["full fixtures scan status FAIL"] = full.status === "FAIL";
const fullSarif = reportToSarif(full);
checks["SARIF preserves findings and redacts snippets"] =
  fullSarif.version === "2.1.0" &&
  fullSarif.runs[0].results.length === full.findings.length &&
  fullSarif.runs[0].results.every((r) => r.properties.redacted === true && !r.message.text.includes("AKIA"));

// The two extensions the port was missing until 2026-07-29. Asserted by file
// rather than only through the totals above, so a regression names the
// extension that stopped being scanned instead of surfacing as a total that
// is off by some number.
checks["**/*.env.* is scanned (app.env.local)"] = full.findings.some(
  (f) => f.file === "app.env.local" && f.rule_id === "aws_access_key_id",
);
checks["**/*.cfg is scanned (settings.cfg)"] = full.findings.some(
  (f) => f.file === "settings.cfg" && f.rule_id === "generic_secret_assignment",
);

// The leading-dot shape (`.env.local`, `.env.production`) is the one a real
// leak actually wears, and it is exactly what `**/*.env` fails to match. It is
// written at runtime instead of committed: a bare `.env*` rule in a user or
// global gitignore is common enough that a committed fixture would silently
// vanish from some clones -- and a fixture that disappears takes its assertion
// with it, leaving a green run over a corpus missing the case it exists for.
{
  const tmp = mkdtempSync(join(tmpdir(), "devguard-scan-dotenv-"));
  writeFileSync(join(tmp, ".env.local"), "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\n");
  writeFileSync(join(tmp, ".env.production"), "GH=ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCD\n");
  const dotenv = runScan({ root: tmp });
  checks["dotfile .env.local is scanned"] = dotenv.findings.some((f) => f.file === ".env.local");
  checks["dotfile .env.production is scanned"] = dotenv.findings.some((f) => f.file === ".env.production");
  checks["dotfile env scan reports FAIL"] = dotenv.status === "FAIL";
  rmSync(tmp, { recursive: true, force: true });
}

// Contract v2: the include list is 29 patterns (14 more than v1) and include
// matches case-insensitively. Both are asserted by scanning real files rather
// than by comparing lists, because a list can be right while the scan still
// skips the file (the matcher, or the case mode, is what decides). Written at
// runtime for the same reason as the dotfile case above.
{
  const NEW_EXTENSIONS = [
    "config", "cs", "aspx", "ascx", "master", "razor", "cshtml", "vb",
    "sql", "xml", "properties", "conf", "service", "envrc",
  ];
  const AWS_LINE = "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\n";
  const tmp = mkdtempSync(join(tmpdir(), "devguard-scan-v2-"));
  const put = (rel, text = AWS_LINE) => {
    const abs = join(tmp, ...rel.split("/"));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  };
  for (const ext of NEW_EXTENSIONS) put(`include/sample.${ext}`);
  put("case/Web.Config");
  put("case/APP.ENV");
  put("case/Query.SQL");
  put("case/SETTINGS.YML");
  put("case/Tool.PS1");
  // Excluded: a root-level directory with a path deeper than the pattern, which
  // a right-aligned component match fails to exclude.
  put("node_modules/pkg/lib/vendored.js");
  put("tests/unit/deep/test_keys.py");
  put("data/a/b/dump.json");
  // Not on the include list at all.
  put("skipped/readme.rst");
  const v2 = runScan({ root: tmp });
  const scannedFiles = new Set(v2.findings.map((f) => f.file));
  for (const ext of NEW_EXTENSIONS) {
    checks[`include v2: **/*.${ext} is scanned`] = scannedFiles.has(`include/sample.${ext}`);
  }
  checks["include is case-insensitive: Web.Config"] = scannedFiles.has("case/Web.Config");
  checks["include is case-insensitive: APP.ENV"] = scannedFiles.has("case/APP.ENV");
  checks["include is case-insensitive: Query.SQL"] = scannedFiles.has("case/Query.SQL");
  checks["include is case-insensitive: SETTINGS.YML"] = scannedFiles.has("case/SETTINGS.YML");
  checks["include is case-insensitive: Tool.PS1"] = scannedFiles.has("case/Tool.PS1");
  checks["exclude: root-level node_modules/ is skipped at any depth"] = !scannedFiles.has("node_modules/pkg/lib/vendored.js");
  checks["exclude: root-level tests/ is skipped at any depth"] = !scannedFiles.has("tests/unit/deep/test_keys.py");
  checks["exclude: root-level data/ is skipped at any depth"] = !scannedFiles.has("data/a/b/dump.json");
  checks["a file outside the include list is not scanned"] = !scannedFiles.has("skipped/readme.rst");
  // 14 new extensions + 5 differently-cased names. The canonical Python scan of
  // this same tree reports 19 files (measured 2026-12-08).
  checks["v2 tree: exactly the expected files were scanned"] = scannedFiles.size === NEW_EXTENSIONS.length + 5;
  rmSync(tmp, { recursive: true, force: true });
}

// Exclude is case-SENSITIVE, but that cannot be asserted on disk: on Windows and
// macOS `Node_Modules/` and `node_modules/` are the same directory, so the file
// would be reported under whichever spelling was created first. In-memory records
// carry the spelling exactly.
{
  const AWS_LINE = "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\n";
  const mem = scanFilesDetailed([
    { path: "Node_Modules/pkg/lib/real.js", text: AWS_LINE },
    { path: "node_modules/pkg/lib/vendored.js", text: AWS_LINE },
    { path: "TESTS/unit/deep/keys.py", text: AWS_LINE },
    { path: "tests/unit/deep/keys.py", text: AWS_LINE },
    // `.git/` is not asserted on disk: the CLI's own directory walk never enters
    // it, so a disk case would pass whether or not the matcher excludes it.
    { path: ".git/hooks/pre-commit.sh", text: AWS_LINE },
  ]);
  const memFiles = new Set(mem.findings.map((f) => f.file));
  checks["exclude is case-sensitive: Node_Modules/ is NOT skipped"] = memFiles.has("Node_Modules/pkg/lib/real.js");
  checks["exclude is case-sensitive: TESTS/ is NOT skipped"] = memFiles.has("TESTS/unit/deep/keys.py");
  checks["exclude stays exact-case: node_modules/ is skipped"] = !memFiles.has("node_modules/pkg/lib/vendored.js");
  checks["exclude stays exact-case: tests/ is skipped"] = !memFiles.has("tests/unit/deep/keys.py");
  checks["exclude: root-level .git/ is skipped at any depth"] = !memFiles.has(".git/hooks/pre-commit.sh");
}

// generic_secret_assignment gained a second alternative in the canonical rule: an
// unquoted value of 8+ characters that contains a digit, and is not a template
// placeholder. The expectations below were measured by scanning these same eight
// files with the canonical Python engine (3 findings: the three `true` rows).
{
  const tmp = mkdtempSync(join(tmpdir(), "devguard-scan-bare-"));
  const cases = [
    ["bare-hit.env", "API_KEY=abcdefgh1\n", true, "unquoted value with a digit is a finding"],
    ["bare-colon.yml", "password: hunter2hunter2\n", true, "unquoted yaml value with a digit is a finding"],
    ["quoted-hit.env", "secret = 'abcdefghij'\n", true, "quoted value is still a finding (no digit needed)"],
    ["bare-nodigit.env", "secret=abcdefghij\n", false, "unquoted value without a digit is not a finding"],
    ["bare-short.env", "secret=abc1\n", false, "unquoted value under 8 characters is not a finding"],
    ["bare-shell-template.env", "password=${DB_PASSWORD_1}\n", false, "a ${...} placeholder is not a finding"],
    ["bare-mustache.yml", "password: {{ vault_password_1 }}\n", false, "a {{...}} placeholder is not a finding"],
    ["bare-angle.env", "api_key=<your-api-key-1>\n", false, "an <...> placeholder is not a finding"],
  ];
  for (const [name, text] of cases) writeFileSync(join(tmp, name), text);
  const bare = runScan({ root: tmp });
  for (const [name, , want, why] of cases) {
    const got = bare.findings.some((f) => f.file === name && f.rule_id === "generic_secret_assignment");
    checks[`generic_secret_assignment: ${why} (${name})`] = got === want;
  }
  rmSync(tmp, { recursive: true, force: true });
}

const excluded = runScan({
  root: FIXTURES,
  exclude: ["**/cloud_tokens.txt", "**/.git/**", "**/node_modules/**"],
});
checks["--exclude override drops cloud_tokens.txt findings"] =
  excluded.summary.total_findings === 10 && !excluded.findings.some((f) => f.file.includes("cloud_tokens"));

const clean = runScan({ root: CLEAN_DIR });
checks["clean directory finds 0"] = clean.summary.total_findings === 0;
checks["clean directory status PASS"] = clean.status === "PASS";

// Allowlist: same rule set + same fixtures/ corpus verified against the
// real Python _apply_allowlist() -- see comment above.
const allowlisted = runScan({
  root: FIXTURES,
  allowlistRules: [
    { rule_id: "google_api_key", reason: "known test fixture, not a real key" },
    { file: "config.py", severity: "WARNING", reason: "reviewed, accepted risk" },
    { file: "*.cfg", severity: "WARNING", reason: "reviewed, accepted risk" },
  ],
});
checks["allowlist suppresses 5 of 14 findings"] =
  allowlisted.summary.total_findings === 9 && allowlisted.summary.suppressed === 5;
checks["allowlist leaves only ERROR findings"] = allowlisted.summary.warning === 0 && allowlisted.summary.error === 9;
checks["allowlist: google_api_key fully suppressed"] = !allowlisted.findings.some((f) => f.rule_id === "google_api_key");

const noAllowlist = runScan({ root: FIXTURES });
checks["no allowlist -> suppressed is 0 (backward compatible)"] = noAllowlist.summary.suppressed === 0;

// An allowlist rule's `file` is matched with fnmatch (the canonical CLI calls
// fnmatch.fnmatch), NOT with the include/exclude list matcher: `*` crosses "/"
// and `[ab]` is a character class. Both answers below were taken from
// fnmatch.fnmatchcase on 2026-12-08; the list matcher answers the opposite for each.
const nestedFinding = { check: "secrets", rule_id: "r", severity: "ERROR", file: "src/deep/x.env", snippet: "" };
checks["allowlist file: `*` crosses a slash (fnmatch, not the list matcher)"] =
  findingMatchesRule(nestedFinding, { file: "*.env" }) === true && matchAny("src/deep/x.env", ["*.env"]) === false;
checks["allowlist file: `[ab]` is a character class (fnmatch, not the list matcher)"] =
  findingMatchesRule({ ...nestedFinding, file: "a.env" }, { file: "[ab].env" }) === true &&
  matchAny("a.env", ["[ab].env"]) === false;
// A call that names no case mode is exact, as in the canonical match_any: the
// two scan lists pass their own mode explicitly, so nothing else exercises the default.
checks["matchAny without a case mode compares exactly"] =
  matchAny("a.py", ["a.py"]) === true && matchAny("A.PY", ["a.py"]) === false;
checks["matchAny honours an explicit case mode"] =
  matchAny("A.PY", ["a.py"], true) === true && matchAny("A.PY", ["a.py"], false) === false;

// --allowlist file loading: explicit path, and the .wrg/allowlist.json
// default-discovery convention (matches the canonical CLI's own default).
{
  const tmp = mkdtempSync(join(tmpdir(), "devguard-scan-allowlist-"));
  const explicitPath = join(tmp, "custom-allowlist.json");
  writeFileSync(explicitPath, JSON.stringify({ rules: [{ rule_id: "google_api_key" }] }));
  const loadedExplicit = loadAllowlist(explicitPath, tmp);
  checks["loadAllowlist: explicit path"] = loadedExplicit.length === 1 && loadedExplicit[0].rule_id === "google_api_key";

  checks["loadAllowlist: missing default path returns []"] = loadAllowlist(null, tmp).length === 0;

  mkdirSync(join(tmp, ".wrg"));
  writeFileSync(join(tmp, ".wrg", "allowlist.json"), JSON.stringify({ rules: [{ rule_id: "stripe_secret_key" }] }));
  const loadedDefault = loadAllowlist(null, tmp);
  checks["loadAllowlist: <root>/.wrg/allowlist.json default-discovery"] =
    loadedDefault.length === 1 && loadedDefault[0].rule_id === "stripe_secret_key";

  // --no-auto-allowlist (autoDiscover=false): the in-tree .wrg/allowlist.json
  // must be ignored, so a scanned repo cannot suppress its own findings when
  // devguard-scan runs as a gate. An explicit --allowlist still works.
  checks["loadAllowlist: auto-discovery off ignores in-tree .wrg/allowlist.json"] =
    loadAllowlist(null, tmp, false).length === 0;
  checks["loadAllowlist: auto-discovery off still honours explicit --allowlist"] =
    loadAllowlist(explicitPath, tmp, false).length === 1;

  rmSync(tmp, { recursive: true, force: true });
}

// --- columns are counted in code points, like Python, not UTF-16 units.
// The corpus fixture (unicode_columns.py) proves this against the canonical
// engine, but only a maintainer with the private source can run that leg.
// These assertions encode the same answers so CI catches a regression too:
// each expected column is the code-point answer, and each differs from what
// UTF-16 arithmetic would produce.
{
  // "🔐x": the emoji is 2 UTF-16 units and 1 code point, so 'x' sits at
  // UTF-16 offset 2 and code-point offset 1 -> column 2, not 3.
  checks["lineCol counts an astral char as one column"] = lineCol("\u{1F510}x", 2)[1] === 2;
  checks["lineCol counts a BMP non-ASCII char as one column"] = lineCol("şx", 1)[1] === 2;
  checks["lineCol is unchanged for ASCII"] = lineCol("abc", 2)[1] === 3;
  // Line numbers were never affected -- U+000A cannot be half a surrogate --
  // but assert it so a future rewrite of the loop cannot break them quietly.
  checks["lineCol still counts lines across astral chars"] =
    lineCol("\u{1F510}\n\u{1F510}\nx", 6)[0] === 3;

  const uni = full.findings.filter((f) => f.file === "unicode_columns.py");
  checks["unicode fixture yields 3 findings"] = uni.length === 3;
  checks["astral prefix does not shift the reported column"] =
    uni.every((f) => f.column === 20);
}

// --- argument handling: every one of these used to end in a clean exit 0 or a
// raw stack trace. A gate that cannot distinguish "nothing found" from "never
// ran" is worse than no gate, because it reports the reassuring answer.
function rejects(fn) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

checks["parseArgs: unknown option is rejected"] = rejects(() => parseArgs([".", "--jsonn"]));
checks["parseArgs: value flag with no value is rejected"] = rejects(() => parseArgs([".", "--exclude"]));
checks["parseArgs: value flag followed by another flag is rejected"] =
  rejects(() => parseArgs([".", "--exclude", "--json"]));
checks["parseArgs: second positional is rejected"] = rejects(() => parseArgs(["a", "b"]));
checks["parseArgs: non-integer --max-file-bytes is rejected"] =
  rejects(() => parseArgs([".", "--max-file-bytes", "12abc"]));
checks["parseArgs: zero --max-file-bytes is rejected"] = rejects(() => parseArgs([".", "--max-file-bytes", "0"]));
checks["parseArgs: empty pattern list is rejected"] = rejects(() => parseArgs([".", "--exclude", " , "]));
{
  const parsed = parseArgs(["fixtures", "--json", "--max-file-bytes", "4096", "--exclude", "a,b"]);
  checks["parseArgs: valid arguments still parse"] =
  parsed.root === "fixtures" && parsed.json === true && parsed.maxFileBytes === 4096 && parsed.exclude.length === 2;
  checks["parseArgs: default root is ."] = parseArgs([]).root === ".";
}
checks["parseArgs: SARIF output path"] = parseArgs([".", "--sarif-output", "out.sarif"]).sarifOutput === "out.sarif";
checks["assertScanRoot: missing directory is rejected"] = rejects(() => assertScanRoot(join(HERE, "no-such-dir")));
checks["assertScanRoot: a file is not a directory"] = rejects(() => assertScanRoot(join(HERE, "cli_smoke.mjs")));
checks["assertScanRoot: real directory passes"] = !rejects(() => assertScanRoot(FIXTURES));

// --- counts: the report must say how much was actually looked at.
{
  const counted = runScan({ root: FIXTURES });
  checks["report counts files scanned"] = counted.summary.files_scanned === 6;
  checks["report counts oversize skips"] = counted.summary.skipped_oversize === 0;

  // --max-file-bytes small enough to exclude everything: findings drop to zero
  // while files_scanned stays 0 and skipped_oversize accounts for the corpus.
  // Without those two fields this is byte-identical to scanning a clean tree.
  const tiny = runScan({ root: FIXTURES, maxFileBytes: 1 });
  checks["--max-file-bytes suppresses findings"] = tiny.summary.total_findings === 0;
  checks["--max-file-bytes is visible in the report"] =
    tiny.summary.files_scanned === 0 && tiny.summary.skipped_oversize === 6;
  checks["a tree where nothing was read is distinguishable from a clean one"] =
    tiny.summary.skipped_oversize !== clean.summary.skipped_oversize;

  // An oversize file that the exclude list would have dropped anyway must not
  // inflate the skipped-for-size count -- that number is a prompt to go look.
  const tmp = mkdtempSync(join(tmpdir(), "devguard-scan-oversize-"));
  mkdirSync(join(tmp, "node_modules"));
  writeFileSync(join(tmp, "node_modules", "bundle.js"), "x".repeat(4096));
  writeFileSync(join(tmp, "real.js"), "y".repeat(4096));
  const mixed = runScan({ root: tmp, maxFileBytes: 1024 });
  checks["excluded oversize files are not counted as size skips"] = mixed.summary.skipped_oversize === 1;
  rmSync(tmp, { recursive: true, force: true });
}

// The README opens with a few lines of this CLI's output on the fixtures. A
// sample inside a code block cannot carry a METRIC marker, so it is held here:
// every quoted line must be a line the CLI prints today, and the "(N more
// lines)" note must account for exactly the finding lines left out.
{
  const repoRoot = join(HERE, "..");
  const run = spawnSync(process.execPath, [join("bin", "scan.mjs"), "fixtures"], {
    cwd: repoRoot,
    encoding: "utf-8",
  });
  const printed = run.stdout.split(/\r?\n/);
  const readme = readFileSync(join(repoRoot, "README.md"), "utf-8").split(/\r?\n/);
  const start = readme.findIndex((l) => l.startsWith("devguard-scan: "));
  const end = start < 0 ? -1 : readme.indexOf("```", start);
  const sample = start < 0 || end < 0 ? [] : readme.slice(start, end).filter((l) => l.trim() !== "");
  const more = sample.map((l) => /^\s*\((\d+) more lines\)$/.exec(l)).find(Boolean);
  const quoted = sample.filter((l) => !/more lines\)$/.test(l));
  const isFinding = (l) => /^\s+(ERROR|WARNING)\s/.test(l);
  checks["README sample shows at least two findings"] = quoted.filter(isFinding).length >= 2;
  checks["README sample: every quoted line is printed by the CLI today"] =
    quoted.length > 0 && quoted.every((l) => printed.includes(l));
  checks["README sample: '(N more lines)' counts the finding lines left out"] =
    Boolean(more) &&
    Number(more[1]) === printed.filter(isFinding).length - quoted.filter(isFinding).length;
}

let ok = true;
for (const [k, v] of Object.entries(checks)) {
  console.log(`${v ? "PASS" : "FAIL"}  ${k}`);
  if (!v) ok = false;
}
console.log(ok ? "\nCLI smoke: PASS" : "\nCLI smoke: FAIL");
process.exit(ok ? 0 : 1);
