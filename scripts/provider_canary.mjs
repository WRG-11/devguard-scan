#!/usr/bin/env node
// Synthetic shape checks: values are built at runtime and are never credentials.
import { matchAny, scanText } from "../scan.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const cases = [
  ["sk-ant-api03-" + "A".repeat(36), "anthropic_api_key"],
  ["sk-ant-" + "admin01-" + "A".repeat(36), "anthropic_api_key"],
  ["sk-ant-" + "api01-" + "A".repeat(36), "anthropic_api_key"],
  ["glpat-" + "A".repeat(20), "gitlab_access_token"],
  ["npm_" + "A".repeat(36), "npm_access_token"],
  ["pypi-AgEI" + "A".repeat(81), "pypi_api_token"],
  ["hf_" + "A".repeat(36), "huggingface_access_token"],
  ["123456:" + "A".repeat(35), "telegram_bot_token"],
  ["-----BEGIN PGP PRIVATE KEY BLOCK-----", "private_key_block"],
  ["-----BEGIN ENCRYPTED PRIVATE KEY-----", "private_key_block"],
];

let failures = 0;
for (const [value, ruleId] of cases) {
  const actual = scanText(value, "sample.txt").map((f) => f.rule_id);
  if (!actual.includes(ruleId) || (ruleId === "anthropic_api_key" && actual.includes("openai_api_key"))) {
    failures++;
    console.log(`FAIL  ${ruleId}: ${actual.join(", ")}`);
  }
}

// Documentation placeholders, short values and unknown key types stay quiet.
for (const value of [
  "sk-ant-" + "admin01-...",
  "sk-ant-" + "admin01-" + "A".repeat(19),
  "sk-ant-" + "sample01-" + "A".repeat(36),
  "task-ant-" + "admin01-" + "A".repeat(36),
]) {
  if (scanText(value, "sample.txt").some((f) => f.rule_id === "anthropic_api_key")) {
    failures++;
    console.log("FAIL  anthropic_api_key fired on text that is not a key");
  }
}

const assignment = "password = '\nExample12345'\npassword = '<placeholder>'\npassword = 'A-real12345'\n";
const assignmentLines = scanText(assignment, "sample.txt")
  .filter((f) => f.rule_id === "generic_secret_assignment")
  .map((f) => f.line);
if (JSON.stringify(assignmentLines) !== "[4]") {
  failures++;
  console.log(`FAIL  assignment line boundary: ${assignmentLines.join(", ")}`);
}

if (!matchAny("Web.Config", ["**/*.config"], true) || matchAny("Web.Config", ["**/*.config"])) {
  failures++;
  console.log("FAIL  include case behavior");
}
if (!matchAny("node_modules/pkg/a.js", ["**/node_modules/**"]) ||
    matchAny("Node_Modules/pkg/a.js", ["**/node_modules/**"])) {
  failures++;
  console.log("FAIL  exclude root/case behavior");
}

if (process.argv[2] === "--write-fixture" && process.argv[3]) {
  mkdirSync(process.argv[3], { recursive: true });
  writeFileSync(join(process.argv[3], "synthetic.txt"),
    cases.map(([value]) => value).join("\n") + "\n" + assignment, "utf-8");
}

console.log(`provider canaries: ${cases.length} formats + line and glob boundaries -- ${failures ? "FAIL" : "PASS"}`);
process.exit(failures ? 1 : 0);
