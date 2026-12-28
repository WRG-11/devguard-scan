# devguard-scan

A secret scanner that runs in your browser, and in CI from the same `scan.js`. Paste code
or drop files and it reports leaked API keys, tokens and private-key blocks by rule and
position, with the value redacted.

For checking a file before you share it, or a working tree in CI. It does not read git
history; [gitleaks](https://github.com/gitleaks/gitleaks) and
[trufflehog](https://github.com/trufflesecurity/trufflehog) do.

Try it in the browser: <https://wrg-11.github.io/devguard-scan/>

Or run it on the bundled synthetic fixtures (Node.js, nothing to install):

```bash
git clone https://github.com/WRG-11/devguard-scan && cd devguard-scan
node bin/scan.mjs fixtures
```

```
devguard-scan: 14 finding(s) (10 error, 4 warning) in fixtures
  6 file(s) scanned
  ERROR   app.env.local:12:19  aws_access_key_id  Possible AWS Access Key ID found.
  ERROR   cloud_tokens.txt:6:13  google_api_key  Possible Google API key found.
  WARNING config.py:2:1  generic_secret_assignment  Potential hardcoded secret assignment.
  (11 more lines)

FAIL
```

Exit code `1` means at least one ERROR-severity finding, `0` means none, and `2` means the
scan did not run (for example a scan root that does not exist), so a typo in a CI path
fails instead of passing.

Nothing is uploaded. The page ships a `Content-Security-Policy` with `connect-src 'none'`,
so the browser itself refuses `fetch`, `XMLHttpRequest` and `WebSocket` connections;
`scripts/csp_check.mjs` checks this in CI.

Status: proof of concept. <!-- METRIC:secret_rule_count -->17<!-- /METRIC:secret_rule_count --> rules, ported from the `wrg_devguard` `scan-secrets` engine.
No dependencies. Not on npm. MIT licensed. [Use it in CI](#use-it-in-ci) · [How the port is checked](#how-this-port-is-kept-honest)

## Why it's interesting

- **0-byte upload, enforced.** All scanning runs in `scan.js` in your browser.
  There is no `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, analytics,
  or external CDN anywhere in the page's source — and the page ships a
  `Content-Security-Policy` with `default-src 'none'; connect-src 'none'`, so
  the browser refuses the request rather than the author promising not to make
  one. Open the DevTools **Network** tab, scan a file, and you will see **zero**
  requests after the initial page load. `scripts/csp_check.mjs` asserts both
  halves in CI; `script-src` is `'self'` with no `'unsafe-inline'`, which is
  why the theme initialiser lives in `theme.js` rather than inline.
- **Secrets are never shown.** Every match is reported as `[REDACTED]`; the raw
  secret value never enters the results table, the DOM, or any payload (parity
  with `secrets.py`).
- **Detection parity** with the canonical Python tool, proven by a test harness
  (see below) — not just visually similar.

## Run it

It uses ES modules, so serve it over http (modules are blocked on `file://`):

```powershell
# from the repo root
py -3 -m http.server 8080
# then open http://localhost:8080/
```

Any static host (GitHub Pages, Netlify, S3) works the same way — a live
instance runs at <https://wrg-11.github.io/devguard-scan/>. After the page
loads, you can disconnect from the network entirely — it keeps working.

## Use it in CI

`scan.js` runs unchanged in Node, so the same engine is also a filesystem CLI
(`bin/scan.mjs`):

```bash
node bin/scan.mjs .                       # scan the current directory, text summary
node bin/scan.mjs . --json                # full JSON report (same schema as the browser)
node bin/scan.mjs . --exclude "**/dist/**,**/*.lock"   # override the built-in exclude list
node bin/scan.mjs . --allowlist .wrg/allowlist.json    # suppress known-accepted findings
node bin/scan.mjs . --max-file-bytes 262144            # lower the 1 MiB per-file cap
node bin/scan.mjs . --sarif-output findings.sarif      # SARIF 2.1.0, for code scanning
```

### SARIF output

`--sarif-output <path>` writes a SARIF 2.1.0 document alongside the normal
report, so a scan can feed GitHub code scanning or any SARIF viewer. The
GitHub Action exposes the same thing as an optional `sarif-output` input;
leaving it empty changes nothing about the previous behaviour.

The findings in the SARIF document are the **same redacted findings** the text
report carries. Exporting to a machine-readable format does not widen what
leaves the scanner -- a secret that is masked in the summary is masked in the
SARIF too.

```yaml
- uses: WRG-11/devguard-scan@v0
  with:
    path: .
    sarif-output: devguard.sarif
- uses: github/codeql-action/upload-sarif@v4
  with:
    sarif_file: devguard.sarif
```

| exit | meaning |
|------|---------|
| `0`  | scan ran, no ERROR-severity finding |
| `1`  | scan ran, at least one ERROR-severity finding |
| `2`  | **the scan did not run** — missing/unreadable scan root, unknown option, bad value |

Exit `2` exists because the alternative is worse than no gate: `bin/scan.mjs`
used to walk a non-existent directory, find nothing and exit `0`, so a typo in
a CI `path:` bought a permanently green check. For the same reason an unknown
option is now an error rather than being treated as the directory to scan, and
every report carries `summary.files_scanned` — a clean result over zero files
is not evidence of anything.

An allowlist (auto-discovered at `<dir>/.wrg/allowlist.json` if present, same
convention as the canonical CLI) suppresses matching findings instead of
failing the scan on them. Pass `--no-auto-allowlist` to skip that in-tree
discovery and honour only an explicit `--allowlist` — the GitHub Action does
this unconditionally, since as a gate it scans code it may not control and the
default file lives inside that code:

```json
{ "rules": [
  { "rule_id": "google_api_key", "file": "**/testdata/**", "reason": "synthetic fixture" }
] }
```

Each field (`check`/`rule_id`/`severity`/`file`/`snippet_contains`) is a
wildcard when omitted; a rule matches when every field it DOES specify
matches. A file that is not valid JSON exits `2`; an `--allowlist` path that does
not exist suppresses nothing and is named in a warning on stderr. Verified byte-for-byte against the canonical `wrg_devguard.cli`
`_apply_allowlist()` with an identical rule set (2026-07-17): same active
findings, same suppressed count.

Or as a GitHub Action, in any repo:

```yaml
- uses: actions/checkout@v7
- uses: WRG-11/devguard-scan@v0
  with:
    path: '.'              # optional, default '.'
    exclude: ''            # optional, comma-separated; overrides the built-in list
    max-file-bytes: ''     # optional, default 1048576
```

Outputs: `total-findings`, `error-count`, `status`, `files-scanned`,
`skipped-oversize`. The action fails the step on exit `2` with an explicit
`::error::` rather than parsing an absent report, and emits a `::warning::`
when `files-scanned` is `0`. The action installs its own Node release with
`actions/setup-node`; later steps in the same job see that release too.

`.github/workflows/self-scan.yml` in this repo runs the action against its
own source as both a real CI gate and a working usage example.

`@v0` is a moving major tag: it follows the newest `v0.x` release, so you get
fixes without opting into a breaking change. Pin `@v0.3.0` for a ref that never
moves, or a commit SHA if you want the strictest guarantee. `@main` still works
and is the least stable of the three.

This page describes `main`, which can be ahead of the last release: the
`[Unreleased]` section of [CHANGELOG.md](CHANGELOG.md) lists what `@v0` does not
have yet, including some of the detection rules below.

## What it detects (<!-- METRIC:secret_rule_count -->17<!-- /METRIC:secret_rule_count --> rules — ported verbatim)

| rule_id                     | severity | source                  |
|-----------------------------|----------|-------------------------|
| `openai_api_key`            | ERROR    | `secrets.py` SECRET_RULES |
| `anthropic_api_key`         | ERROR    | "                       |
| `github_token`              | ERROR    | "                       |
| `aws_access_key_id`         | ERROR    | "                       |
| `slack_token`               | ERROR    | "                       |
| `private_key_block`         | ERROR    | "                       |
| `generic_secret_assignment` | WARNING  | "                       |
| `gitlab_access_token`       | ERROR    | "                       |
| `npm_access_token`          | ERROR    | "                       |
| `pypi_api_token`            | ERROR    | "                       |
| `huggingface_access_token`  | ERROR    | "                       |
| `telegram_bot_token`        | ERROR    | "                       |
| `google_api_key`            | ERROR    | "                       |
| `stripe_secret_key`         | ERROR    | "                       |
| `github_fine_grained_pat`   | ERROR    | "                       |
| `slack_webhook_url`         | ERROR    | "                       |
| `github_session_cookie`     | ERROR    | "                       |

Include/exclude follow `secrets.py` `DEFAULT_INCLUDE` (<!-- METRIC:include_pattern_count -->29<!-- /METRIC:include_pattern_count -->
patterns) + `policy.py` `DEFAULT_EXCLUDE` (<!-- METRIC:exclude_pattern_count -->31<!-- /METRIC:exclude_pattern_count -->
patterns) — e.g. `node_modules/`, `dist/`, `*.png`, `*.lock` are skipped, and
only `.env`/`.env.*`/`.cfg`/`.py`/`.js`/`.json`/`.config`/`.sql`/`.xml`/... extensions are scanned.
Include matches case-insensitively (`Web.Config` and `APP.ENV` are scanned) and
exclude case-sensitively (a directory spelled `Node_Modules` is an ordinary one).
Patterns use the canonical glob subset: `**/` is zero or more whole directories,
`*` and `?` stay within one path segment, and `[abc]` is not a character class,
so `--include '*.py'` matches `x.py` but not `src/x.py` (write `**/*.py`). An
allowlist rule's `file` field is matched with `fnmatch` instead, as in the
canonical tool. The file name you assign
to pasted content drives those rules. The "Advanced: include/exclude patterns"
section in the UI lets you override either list for a one-off scan (e.g. to
force-include a file extension not in the default list) without touching the
built-in defaults. A "Download report (.json)" button exports the last scan
result in the same schema as `--json` on the CLI.

## How this port is kept honest

`scan.js` is a port, and a port drifts. This repo checks that two ways, and the
distinction matters:

**Contract check** (`scripts/contract_check.mjs`) compares the *lists* — rule
ids, regex sources, severities, messages, `DEFAULT_INCLUDE`, `DEFAULT_EXCLUDE`,
the size cap and the include/exclude case modes - against `parity/contract.json`, generated from the canonical
Python source and copied here verbatim (with a sha256 over the document, so a
contract edited by hand to match the code is rejected). It needs no Python and
no access to the canonical source, so it runs in CI on every push.

**Parity harness** compares the *findings* both engines produce over
`fixtures/`. It needs the canonical source and therefore only runs locally, for
a maintainer.

The second one cannot see a divergence the corpus does not exercise, and on
2026-07-21 it did not: the canonical include list gained `**/*.env.*` and
`**/*.cfg`, this port did not, `fixtures/` contained neither extension, and the
harness reported ALL GREEN for eight days while the published demo, CLI and
Action all skipped `.env.local` and `setup.cfg`. The contract check exists
because of that, and `scripts/contract_selftest.mjs` runs
<!-- METRIC:contract_selftest_checks -->15<!-- /METRIC:contract_selftest_checks --> cases through it: deliberately broken
contracts that must each be caught, plus the real one, which must still pass so
the self-test cannot be satisfied by a checker that rejects everything.

```powershell
# everything, including the maintainer-only Python leg
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\run_parity.ps1 `
  -WrgDevguardSrc <wrg_devguard-checkout>/src
```

```bash
npm test    # the Node-only checks; the glob differential also needs Python (see CONTRIBUTING.md)
```

The steps of `run_parity.ps1`:

1. Contract check: this engine's rule + glob lists and case modes vs `parity/contract.json`.
2. Contract self-test: mutated contracts, each of which must be caught.
3. Runs the JS engine (`scan.js`) over `fixtures/` via Node.
4. Runs the **canonical Python** `wrg_devguard.secrets.scan_secrets()` over the
   same `fixtures/` and compares finding sets + severity counts
   (`rule_id`/`file`/`line`/`column`). *Maintainer-only; skipped otherwise.*
5. Glob differential: about 68,000 pattern/path cases whose expected answers
   come from a verbatim copy of the canonical glob translation (the list matcher,
   in both case modes, with Unicode case folding, a newline and a non-BMP
   character) and from CPython's `fnmatch` (the allowlist matcher), replayed
   against `matchAny` and `fnmatchCase`, plus a ReDoS probe for each. CPython
   stdlib only, so this runs in CI too.
6. CSP and no-network audit, then UI-path smoke: the browser glue renders findings with `[REDACTED]` and
   never the raw value, a dropped directory's nested files are picked up, and
   an include-override reaches the scan.
7. CLI smoke: `bin/scan.mjs` finds the same
   <!-- METRIC:corpus_finding_count -->14<!-- /METRIC:corpus_finding_count -->/<!-- METRIC:corpus_finding_count -->14<!-- /METRIC:corpus_finding_count --> corpus findings, honours
   `--exclude`/`--allowlist`/`--max-file-bytes`, and reports how many files it
   actually read.
8. Exit codes, across the real process boundary: findings give 1, clean gives 0,
   missing root / unknown flag / malformed value give 2.

> The Python CLI's `--json-out` is fully redacted (counts only, no locations)
> for OPSEC, so step 4 is checked against the detection *library* directly via
> `scripts/py_reference_dump.py` — the same code the CLI calls.

**Last run:** <!-- METRIC:corpus_finding_count -->14<!-- /METRIC:corpus_finding_count -->/<!-- METRIC:corpus_finding_count -->14<!-- /METRIC:corpus_finding_count -->
findings byte-identical across the <!-- METRIC:secret_rule_count -->17<!-- /METRIC:secret_rule_count -->-rule corpus,
summary counts identical (<!-- METRIC:corpus_error_count -->10<!-- /METRIC:corpus_error_count --> ERROR +
<!-- METRIC:corpus_warning_count -->4<!-- /METRIC:corpus_warning_count --> WARNING); contract self-test
<!-- METRIC:contract_selftest_checks -->15<!-- /METRIC:contract_selftest_checks -->/<!-- METRIC:contract_selftest_checks -->15<!-- /METRIC:contract_selftest_checks -->; UI smoke
<!-- METRIC:ui_smoke_checks -->13<!-- /METRIC:ui_smoke_checks -->/<!-- METRIC:ui_smoke_checks -->13<!-- /METRIC:ui_smoke_checks -->; CLI smoke
<!-- METRIC:cli_smoke_checks -->91<!-- /METRIC:cli_smoke_checks -->/<!-- METRIC:cli_smoke_checks -->91<!-- /METRIC:cli_smoke_checks -->; exit codes
<!-- METRIC:exit_code_checks -->14<!-- /METRIC:exit_code_checks -->/<!-- METRIC:exit_code_checks -->14<!-- /METRIC:exit_code_checks -->.

Every number in that line is stamped by `scripts/readme_stamp.mjs`, which
measures them by running the suites; CI fails on drift. They were hand-written
prose until 2026-07-29, and were wrong within an afternoon of edits.

## Fixtures

`fixtures/` contains **synthetic-only** content — every "secret" is
fake/non-functional and exists solely to exercise the rules plus the
include/exclude/no-false-positive paths. No real credential is committed.

## Not on npm

`package.json` is `private: true`, so `npx devguard-scan` does not work and is
not meant to. The `bin` entry exists for `npm link` and for the Action, which
invokes `bin/scan.mjs` by path. Publishing to npm would mean owning a package
name and a release cadence for a proof-of-concept whose canonical
implementation lives elsewhere; the Action and a `git clone` cover the same
ground without that. If that changes it will be a deliberate decision with a
tag behind it, not a side effect.

## Out of scope

git/repo clone · policy-lint / ai_check / threat checks · accounts / backend /
network · Pyodide · publishing/hosting. Single page, single job: secret-scan.

## Help

Questions, false alarms and missed secrets go to the
[issue tracker](https://github.com/WRG-11/devguard-scan/issues); never paste a live secret
there. Report a vulnerability privately, as [SECURITY.md](SECURITY.md) describes. The file
list and the test setup are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT; see [LICENSE](LICENSE).

## Related projects

- [wrg-sigma-rules](https://github.com/WRG-11/wrg-sigma-rules): Sigma rules for ransomware, threat
  actors and AI/LLM vulnerabilities, with an MCP server that validates and converts them
- [mcp-objauthz-lab](https://github.com/WRG-11/mcp-objauthz-lab): a vulnerable-by-design MCP
  server for practising object-level authorization bugs, with Semgrep rules that look for them
- [osint-trust-envelope](https://github.com/WRG-11/osint-trust-envelope): a Python library that limits
  how confident an OSINT result is allowed to look, by source type
- [ai-security-toolkit](https://github.com/WRG-11/ai-security-toolkit): a prompt injection detector, an
  LLM scanner and an LLM firewall in standard-library Python, with two vulnerable labs
- [desktop-automation-mcp](https://github.com/WRG-11/desktop-automation-mcp): an MCP server that operates
  only the Windows application windows named in a policy file
