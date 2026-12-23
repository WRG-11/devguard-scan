#!/usr/bin/env node
// JS side of the glob differential harness: replays the Python-generated oracle
// (scripts/glob_corpus.py) against the shared engine and fails on any divergence,
// then times the pattern shape that used to hang the scanner.
//
// Two matchers are replayed, because the canonical scanner uses two:
//   kind "glob"     include/exclude lists  -> matchAny(path, [pattern], ignoreCase)
//   kind "fnmatch"  an allowlist `file`    -> fnmatchCase(path, pattern)
//
// Usage:
//   python scripts/glob_corpus.py glob_corpus.json
//   node scripts/glob_parity_check.mjs glob_corpus.json
//
// Exit 0 when every case agrees and the hostile pattern answers promptly.
import { readFileSync } from "node:fs";
// Namespace import: a matcher the engine does not export is reported as a
// failure below instead of killing the script with a SyntaxError.
import * as engine from "../scan.js";

const { matchAny } = engine;
const corpusPath = process.argv[2] || "glob_corpus.json";
const cases = JSON.parse(readFileSync(corpusPath, "utf-8"));

const replay = {
  glob: (c) => matchAny(c.path, [c.pattern], c.ignore_case),
  fnmatch: (c) => engine.fnmatchCase(c.path, c.pattern),
};
const kinds = new Map();
const mismatches = [];
for (const c of cases) {
  const run = replay[c.kind];
  kinds.set(c.kind, (kinds.get(c.kind) || 0) + 1);
  if (!run) {
    mismatches.push({ ...c, got: "unknown case kind" });
    continue;
  }
  let got;
  try {
    got = run(c);
  } catch (err) {
    got = `threw ${err.constructor.name}: ${err.message}`;
  }
  if (got !== c.expected) mismatches.push({ ...c, got });
}

for (const m of mismatches.slice(0, 25)) {
  console.log(
    `FAIL  ${m.kind} pattern=${JSON.stringify(m.pattern)} path=${JSON.stringify(m.path)} ` +
      `ignore_case=${m.ignore_case} python=${m.expected} js=${m.got}`,
  );
}
if (mismatches.length > 25) {
  console.log(`  ... and ${mismatches.length - 25} more`);
}

// A glob reaches matchAny from --include/--exclude and from an allowlist rule's
// `file` field, which is read out of the scanned repository itself. Under the
// old translate-to-RegExp approach this shape backtracked exponentially: 22
// characters were enough to hang a scan indefinitely, so a scanned repo could
// silence the scanner by shipping one .wrg/allowlist.json entry. Budget is
// deliberately loose -- the point is linear vs exponential, not a microbenchmark.
//
// Both matchers are probed, each with the hostile shape that suits it, and the
// list matcher in both case modes: the case-folding branch is new code on the
// same untrusted input.
const HOSTILE = "*a".repeat(12) + "*b";
const HOSTILE_GLOBSTAR = "**/*a".repeat(8) + "**/*b";
const SUBJECT = "a".repeat(40) + "!";
const BUDGET_MS = 250;
const probes = [
  ["fnmatchCase", () => engine.fnmatchCase(SUBJECT, HOSTILE), HOSTILE],
  ["matchAny", () => matchAny(SUBJECT, [HOSTILE], false), HOSTILE],
  ["matchAny/ignoreCase", () => matchAny(SUBJECT, [HOSTILE], true), HOSTILE],
  ["matchAny/globstar", () => matchAny(SUBJECT, [HOSTILE_GLOBSTAR], false), HOSTILE_GLOBSTAR],
  ["matchAny/globstar/ignoreCase", () => matchAny(SUBJECT, [HOSTILE_GLOBSTAR], true), HOSTILE_GLOBSTAR],
];
let slowest = 0;
let slow = false;
for (const [name, run, pattern] of probes) {
  const t0 = process.hrtime.bigint();
  let note = "";
  try {
    run();
  } catch (err) {
    note = ` threw ${err.constructor.name}: ${err.message}`;
    slow = true;
  }
  const elapsed = Number(process.hrtime.bigint() - t0) / 1e6;
  slowest = Math.max(slowest, elapsed);
  if (elapsed > BUDGET_MS || note) {
    slow = true;
    console.log(
      `FAIL  redos guard (${name}): ${pattern.length}-char pattern took ${elapsed.toFixed(1)}ms ` +
        `(budget ${BUDGET_MS}ms)${note || " -- matching is not linear"}`,
    );
  }
}

// The README quotes the corpus size to the nearest thousand; hold it to that.
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf-8");
const documented = readme.match(/about ([\d,]+) pattern\/path cases/)?.[1];
const stale = documented?.replaceAll(",", "") !== String(Math.round(cases.length / 1000) * 1000);
if (stale) {
  console.log(`FAIL  README says about ${documented} pattern/path cases, the corpus has ${cases.length}`);
}

const failed = mismatches.length || slow || stale;
const perKind = [...kinds].map(([k, n]) => `${n} ${k}`).join(" + ");
console.log(
  `glob parity: ${cases.length} cases (${perKind}), ${mismatches.length} mismatch(es), ` +
    `slowest redos probe ${slowest.toFixed(1)}ms -- ${failed ? "FAIL" : "PASS"}`,
);
process.exit(failed ? 1 : 0);
