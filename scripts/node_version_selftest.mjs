#!/usr/bin/env node
// Prove node_version_check.mjs fails when it should. A guard that only ever
// passes is indistinguishable from no guard.
//
// Usage: node scripts/node_version_selftest.mjs    (exit 0 if every case holds)
import { problems } from "./node_version_check.mjs";

const action = (version) => `runs:\n  steps:\n    - with:\n        node-version: '${version}'\n`;
const tests = (list) =>
  `jobs:\n  smoke:\n    strategy:\n      matrix:\n        node: [${list}]\n    steps:\n      - with:\n          node-version: \${{ matrix.node }}\n`;
const pinned = (version) => `jobs:\n  lint:\n    steps:\n      - with:\n          node-version: ${version}\n`;

const clean = { "action.yml": action("24"), "tests.yml": tests("'22', '24'"), "other.yml": pinned("'22'") };

const cases = [
  ["action-pin-left-behind", { ...clean, "action.yml": action("20") }, "action.yml"],
  ["release-dropped-from-the-matrix", { ...clean, "tests.yml": tests("'22'") }, "action.yml"],
  ["workflow-pin-outside-the-matrix", { ...clean, "other.yml": pinned("20") }, "other.yml"],
  ["second-pin-in-one-file", { ...clean, "other.yml": pinned("'22'") + pinned("'18'") }, "other.yml"],
  ["prefix-of-a-tested-release", { ...clean, "action.yml": action("2") }, "action.yml"],
  ["matrix-not-readable", { ...clean, "tests.yml": "jobs: {}\n" }, "tests.yml"],
  ["action-pin-not-readable", { ...clean, "action.yml": "runs: {}\n" }, "action.yml"],
];

let failed = 0;
for (const [name, files, blamed] of cases) {
  const found = problems(files);
  const ok = found.some((line) => line.startsWith(`${blamed}:`));
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} -- expected a problem in ${blamed}, got ${JSON.stringify(found)}`);
}

const quiet = problems(clean);
if (quiet.length) failed++;
console.log(`${quiet.length ? "FAIL" : "PASS"}  pins inside the matrix pass (the checker is not just always-fail)`);

console.log(`node version self-test: ${failed ? "FAIL" : "PASS"}`);
process.exit(failed ? 1 : 0);
