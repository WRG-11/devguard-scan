# Changelog

All notable changes to `devguard-scan` (devguard-in-browser) are documented
here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

> **Versioning note:** the in-tree version is `0.3.0` (`package.json`).
> Releases are cut as Git tags: `v0.3.0` (2026-09-05) is the latest
> published one, and `v0` is a moving major alias that points at it.
> `uses: WRG-11/devguard-scan@v0.3.0` pins an exact release;
> `@main` tracks a moving branch. Cutting a tag is a maintainer action;
> see "Releasing" at the end of this file.
>
> This note previously said no tags or releases existed. They had existed
> since 2026-07-29 -- the tag was cut and the note was not updated, so a
> reader (and a later contributor) was told the opposite of the truth for
> five weeks, and an entry meant for 0.3.0 was filed under `[Unreleased]`
> because of it. It then kept naming `v0.2.0` as the latest release for
> three months after `v0.3.0` was published.

## [Unreleased]

### Changed -- action runtime

- The action installs Node 24 instead of Node 20, whose upstream support ended
  on 2026-04-30. As before, later steps of the calling job see the release the
  action installed. `@v0` and `@v0.3.0` still install Node 20 until a release
  carries this change.
- CI runs on Node 22, 24 and 26 (was 20, 22 and 24).
- `scripts/node_version_check.mjs`: fails when `action.yml` or a workflow
  installs a Node release that the test matrix does not run, with
  `scripts/node_version_selftest.mjs` to prove that it does. Part of `npm test`.

### Changed -- documentation

- README says that `main` can be ahead of `@v0`, what a missing `--allowlist`
  path does, and that the action's Node release stays on the job's path.
- CONTRIBUTING no longer says the browser page works from `file://`: `app.js` is
  an ES module and browsers block it there.
- The list of what `npm test` covers, the file list, a stale source line number
  and the description of a sibling repository are corrected.
- `scripts/docs_check.mjs` compares the rule table, sample output, file and step
  lists, size cap and action outputs with the code, and the glob replay compares
  the documented case count. `scripts/docs_selftest.mjs` proves the former fails.
- README says who the scanner is for, that it does not read git history, and where to
  ask for help. The file list moved to CONTRIBUTING, and `docs_check.mjs` reads it there.
- An issue form for false positives and bugs asks for made-up values instead of real
  credentials, and sends a missed secret to private reporting.

### Added -- detection

- `github_session_cookie`: the GitHub login cookie in a request header, a
  `cookies.txt` row, JSON or an assignment. It opens the account without a
  password or a second factor. GitHub does not document the value's length; the
  rule asks for at least 40 characters and a digit. Browser exports that keep
  `name` and `value` in separate JSON fields are not matched.
- `parity/contract.json` is again the canonical file byte for byte: 17 rules,
  digest `a63bca0ecff4fe3a`.
- `anthropic_api_key` also matches the two admin key types, `sk-ant-admin01-`
  and `sk-ant-api01-`. Until now only `sk-ant-api03-` was reported, so a leaked
  key that can manage an organization passed the scan. The prefixes are the ones
  in [Anthropic's documentation](https://platform.claude.com/docs/en/manage-claude/compliance-api-access).
- Six provider token rules, matching the canonical `scan-secrets` engine (now
  16 rules): `anthropic_api_key` (`sk-ant-api03-`), `gitlab_access_token`
  (`glpat-`), `npm_access_token` (`npm_`), `pypi_api_token` (`pypi-`),
  `huggingface_access_token` (`hf_`) and `telegram_bot_token`
  (`<digits>:<secret>`).
- `scripts/provider_canary.mjs`: builds one synthetic value per new format at
  run time (no credential-shaped literal in the repository) and checks the
  expected rule fires, plus the line and placeholder boundaries below. Part of
  `npm test`.

### Changed -- detection

- `openai_api_key` no longer fires on an Anthropic key (`sk-ant-...`); that key
  is reported once, as `anthropic_api_key`.
- `private_key_block` also matches `ENCRYPTED PRIVATE KEY` and
  `PGP PRIVATE KEY BLOCK` headers.
- `generic_secret_assignment` no longer spans a line break between the name
  and the value, and a quoted value starting like a template placeholder
  (`<`, `${`, `{{`) is not a finding.
- `parity/contract.json` carries the 16 rules; new digest `d38768737a445d1f`.

Brings the engine to the canonical scanner contract, version 2
(`parity/contract.json`), and replaces the include/exclude matcher with the
canonical one. The browser demo, the CLI and the Action now scan a different
set of files than before; see "Fixed -- detection" and "Changed" below. The
remaining entries are documentation and comments.

### Fixed -- detection

- `DEFAULT_INCLUDE` was missing 14 patterns. The canonical list
  grew from 15 to 29 patterns and this port stayed at 15, so `**/*.config`,
  `**/*.cs`, `**/*.aspx`, `**/*.ascx`, `**/*.master`, `**/*.razor`,
  `**/*.cshtml`, `**/*.vb`, `**/*.sql`, `**/*.xml`, `**/*.properties`,
  `**/*.conf`, `**/*.service` and `**/*.envrc` files were skipped outright. Same
  failure as the 2026-07-21 one, in the same place.
- Include now matches case-insensitively. `Web.Config`, `APP.ENV` and
  `Query.SQL` were skipped because the lists were compared exactly. The case
  mode now travels in the contract (`glob_ignore_case`: include `true`, exclude
  `false`) and `scripts/contract_check.mjs` compares it, because a port that
  kept matching include exactly passes every list comparison and still skips
  the file.
- Root-level excluded directories are now excluded at any depth.
  `node_modules/pkg/lib/x.js`, `.git/hooks/x.sh` and `tests/unit/deep/x.py` at
  the scan root were scanned, because the old matcher right-aligned a fixed
  number of path components; the canonical tool stopped doing that. Findings
  inside vendored trees no longer appear.
- `generic_secret_assignment` follows the canonical rule. Besides a quoted
  value, an unquoted value of 8+ characters that contains a digit is a finding
  (`API_KEY=abcdefgh1`, `password: hunter2hunter2`), unless it starts like a
  template placeholder (`${`, `{{`, `<`).
- The committed glob corpus, whose answers come from the canonical translation,
  disagreed with the previous matcher on 2,524 of 64,980 include/exclude cases
  and agrees with the new one on all of them.

### Changed

- An `--allowlist` path that does not exist now draws a warning on stderr. The
  exit code and the report are unchanged.
- Glob syntax for `--include`, `--exclude` and the UI overrides is now the
  canonical subset. `**/` matches zero or more whole directories, `*` and `?`
  stay within one path segment, and `[abc]` is not a character class. So
  `--include '*.py'` no longer matches `src/x.py` (use `**/*.py`), and
  `--exclude 'src/*.py'` no longer matches `src/deep/x.py`. An allowlist rule's
  `file` field is a different matcher in the canonical tool (`fnmatch`) and
  keeps its previous behaviour, character classes and all.
- `parity/contract.json` is contract version 2 (29 include patterns, 31 exclude
  patterns, 10 rules, `glob_ignore_case`), copied verbatim from the canonical
  repository; `scripts/contract_check.mjs` refuses any other version.
- `matchAny` takes the case mode as a third argument and the engine exports
  `INCLUDE_IGNORE_CASE` and `EXCLUDE_IGNORE_CASE`; the allowlist matcher is
  exported as `fnmatchCase`.
- The README opens with what the scanner is, the browser link, the command
  that runs it on the bundled fixtures and a sample of what that prints. The
  title is now the repository name, `devguard-scan`.
- The README no longer carries the "Phase 2" section; plans are not part of
  this repository. "Out of scope (MVP)" is now "Out of scope".
- Comments and usage text describe the canonical Python source as a private
  repository, and the maintainer-only parity leg takes a neutral placeholder
  path (`<wrg_devguard-checkout>/src`). Touches `README.md`, `SECURITY.md`,
  `scan.js` (header comment), `scripts/run_parity.ps1`,
  `scripts/py_reference_dump.py` and the CI workflow comment.
- `SECURITY.md` names one reporting channel, GitHub private vulnerability
  reporting. The e-mail alternative is removed.

### Added

- Three checks in `scripts/cli_smoke.mjs` hold the README's output sample
  against what the CLI prints on the fixtures, including the count in its
  "(N more lines)" note.
- `scripts/cli_smoke.mjs` scans real files for each of the 14 new extensions, for
  differently-cased names, for root-level excluded directories at depth, and for
  the quoted/unquoted/placeholder shapes of `generic_secret_assignment`. The
  expectations were taken from a scan of the same files by the canonical engine.
- `scripts/contract_selftest.mjs` proves four more ways the checker must fail:
  a flipped include or exclude case mode, a dropped `glob_ignore_case` field and
  a malformed one.
- `scripts/glob_corpus.py` is rebuilt around a verbatim copy of the canonical glob
  translation (stdlib `re` only) and emits two kinds of case: the list matcher in
  both case modes, including Unicode case folding, a newline and a character
  outside the BMP, and the allowlist's `fnmatch`.

### Known differences

- The unquoted alternative of `generic_secret_assignment` asks for a digit with
  `\d`, which is ASCII-only in JavaScript and any Unicode decimal digit in Python.
  An unquoted value whose only digit is an Arabic-Indic one (`secret=abcdefg` plus
  U+0663 plus `x`) is a finding in the canonical tool and not here. The contract
  requires the rule source verbatim with flags `gim`, which leaves no room for a
  Unicode-aware class.

## [0.3.0] - 2026-09-05

SARIF export, so a scan can feed a code-scanning pipeline instead of only
a terminal.

### Added

- **SARIF 2.1.0 export (`--sarif-output <path>`).** The CLI and the Action can
  now write findings as SARIF, so a scan can feed GitHub code scanning or any
  SARIF-consuming viewer instead of only stdout. The Action exposes it as the
  optional `sarif-output` input; leaving it empty keeps the previous behaviour
  exactly. **Redaction is unchanged**: the SARIF document carries the same
  redacted findings the text report does -- exporting to a machine format does
  not widen what leaves the scanner.

## [0.2.0] - 2026-07-29


Staged as `0.2.0`. Two rounds of work: the `0.1.0` follow-ups (allowlist, CLI,
Action, UI fixes), and then a parity/measurement round that found the port had
silently stopped scanning `.env.local` and `.cfg` files.

### Fixed -- detection

- **`DEFAULT_INCLUDE` parity: `**/*.env.*` and `**/*.cfg` were missing.** The
  canonical `secrets.py` gained both on 2026-07-21; this port last
  hand-verified parity on 2026-07-17 and never picked them up. `**/*.env` does
  not match a suffixed env file, so `.env.local` / `.env.production` and
  `setup.cfg` / `tox.cfg` -- the two places a leak most often sits -- were
  skipped by the browser demo, the CLI and the Action alike. Measured on one
  directory before the fix: canonical Python 3 findings including an AWS key in
  `.env.local`, this engine 1. The live GitHub Pages copy carried the same gap.
- **Columns are counted in code points, not UTF-16 units.** `RegExp.exec`
  returns a UTF-16 offset and Python's `match.start()` a code-point offset, so
  any character outside the BMP before a match made this engine report a column
  two higher than the canonical tool for the same finding. Previously
  documented as a known divergence and left alone because the corpus is ASCII;
  the corpus is not the input.

### Fixed -- the gate itself

- **A misconfigured scan reported a clean tree.** `node bin/scan.mjs ./typo`
  walked a directory that does not exist, found nothing and exited `0`; a
  mistyped flag such as `--jsonn` was silently taken as the directory to scan,
  with the same result; a flag missing its value died with a raw `TypeError`
  stack trace. As a CI gate the first two are the dangerous ones -- a typo in
  the Action's `path:` input buys a permanently green check. Added exit code
  `2` for "the scan did not run", and the Action now fails the step on it
  explicitly instead of parsing an absent report.
- Reports carry `files_scanned`, `skipped_oversize` and `skipped_unreadable`.
  "0 findings" and "0 files matched the include list" used to be the same
  output. The fields are `null` rather than `0` when not measured, so
  "unmeasured" stays distinguishable from "measured, and it was zero".
- `scripts/js_reference_dump.mjs` now mirrors `read_text_safely`: an unreadable
  directory or a file vanishing mid-walk no longer aborts the dump, and a file
  over the size cap is skipped rather than read and scanned -- the harness must
  not diverge from the engine it measures.

### Added -- so it cannot drift again

- **`parity/contract.json` + `scripts/contract_check.mjs`.** Parity was checked
  by scanning `fixtures/` with both engines and diffing the findings, which is
  exactly as good as the corpus: it printed ALL GREEN for eight days over the
  include-list gap above, because `fixtures/` contained neither extension. The
  contract file carries the canonical rule ids, regex sources, severities,
  messages, both glob lists and the size cap, sealed with a sha256 so it cannot
  be hand-edited to match the code. Comparing lists needs no Python and no
  access to the private canonical source, so unlike the parity harness it runs
  in CI on every push.
- **`scripts/contract_selftest.mjs`** -- ten deliberately broken contracts that
  must each be caught with a message naming the problem, plus the real one,
  which must still pass. A guard that has only ever been seen to pass is an
  assumption.
- **`.github/workflows/tests.yml`** -- the repository's own suite, in CI, for
  the first time. Contract check, self-test, CSP audit, UI smoke, CLI smoke,
  exit codes (node 20/22/24), the glob differential, EOL and README-marker
  checks; weekly as well as on push, since the canonical contract can move
  without anything here changing.
- The glob differential could not have run in CI regardless: its oracle corpus
  is gitignored. It is now generated in the job -- `glob_corpus.py` is CPython
  stdlib only, because Python's own `fnmatch`/`pathlib` *is* the contract being
  ported. 2950 cases, 0 mismatches.
- **`scripts/exit_code_smoke.mjs`** -- covers what `cli_smoke` cannot: it
  imports the functions, so it never executes `main()`, where the exit code
  that CI actually consumes is produced.
- **`scripts/csp_check.mjs` + a strict `Content-Security-Policy`.** The 0-byte
  upload claim was true and verified by reading, which does not survive the
  next edit. `index.html` now ships `default-src 'none'; connect-src 'none'`,
  so a request is refused by the browser instead of being trusted not to
  happen. `script-src 'self'` with no `'unsafe-inline'` also closes inline
  event handlers, the realistic XSS shape for a page that renders
  attacker-chosen file names; that required moving the pre-paint theme
  initialiser into `theme.js`.
- **`scripts/readme_stamp.mjs`** -- ten measured metrics stamped into README
  markers, `--check` in CI. "Last run: 9/9 findings ... CLI smoke PASS (14/14)"
  was hand-maintained prose and was wrong within an afternoon of edits.
- **`--max-file-bytes`** on the CLI and the Action. The engine already
  supported the option; nothing exposed it.
- **`.gitattributes` + `scripts/eol_check.mjs`.** The index stored `README.md`
  and `run_parity.ps1` as CRLF and everything else as LF, so an edit from a
  tool with different defaults rewrote every line and buried the real change.

### Added -- earlier in this cycle

- **Allowlist support** (`scan.js`: `findingMatchesRule`/`applyAllowlist`;
  `bin/scan.mjs`: `--allowlist <path>`, auto-discovers `<dir>/.wrg/
  allowlist.json`; browser: n/a this round, CLI/CI is the primary use case).
  Every prior report hardcoded `summary.suppressed` to `0` -- the canonical
  CLI's real allowlist mechanism (`_apply_allowlist`, matches on
  check/rule_id/severity/file-glob/snippet_contains) was never ported.
  Cross-checked directly against `wrg_devguard.cli._apply_allowlist()` with
  an identical rule set (2026-07-17): 9 findings -> 5 active + 4 suppressed,
  same findings suppressed, same counts.
- **Browser UI: include/exclude override** -- a collapsible "Advanced"
  section lets a one-off scan override either glob list (e.g. force-include
  an extension the built-in list skips) without touching the defaults.
  Verified with a dedicated UI-smoke scenario (a no-extension file is
  skipped by default, then picked up once overridden).
- **Browser UI: "Download report (.json)" button** -- exports the last scan
  result (same schema as CLI `--json`) as a local file download; disabled
  until a scan has run, re-disabled on Clear.

- **`bin/scan.mjs`** -- a filesystem CLI over the same zero-dependency engine
  (`scan.js`) the browser uses. `node bin/scan.mjs <dir> [--include ...]
  [--exclude ...] [--json]`, exit code 1 on any ERROR-severity finding.
  `scan.js` was already documented as running "in browser AND Node" but the
  only Node entrypoint was the internal parity-dump script; this makes that
  capability directly usable (pre-commit hook, plain CI step).
- **`action.yml`** -- a composite GitHub Action wrapping the CLI, so other
  repos can add `uses: WRG-11/devguard-scan@main` as a secret-scan CI gate
  without vendoring anything. Exposes `path`/`include`/`exclude` inputs and
  `total-findings`/`error-count`/`status` outputs.
- `.github/workflows/self-scan.yml` -- dogfoods `action.yml` against this
  repo's own source on every push/PR (also the working usage example).
- `scripts/cli_smoke.mjs` -- smoke-tests `bin/scan.mjs` (known-corpus finding
  count, `--exclude` override, clean-directory PASS/exit-0), wired into
  `run_parity.ps1` as step 5/5.
- `index.html`/`app.js`: light/dark theme toggle (CSS custom-property token
  swap via `[data-theme]`; localStorage-persisted, falls back to
  `prefers-color-scheme`, applied pre-paint to avoid a flash of the wrong
  theme). Purely cosmetic -- no change to scanning behavior.
- `app.js`: real recursive directory-drop support via the
  `DataTransferItem.webkitGetAsEntry()` + `FileSystemDirectoryReader` walk.
  The UI copy already claimed "Folders supported in Chromium" but the drop
  handler only ever read `dataTransfer.files` (flat, top-level files only --
  a dropped folder contributes nothing there); nested files never actually
  reached the scanner. Verified end-to-end with a new UI-smoke scenario
  (nested `project/sub/nested.env` -> finding rendered with its relative
  path, secret redacted).

### Changed

- docs(README): reconciled the "parked" status note with the live GitHub Pages
  demo — the README now links the live instance and scopes "parked" to the
  Pyodide pattern only. (a0a1673)

### Fixed

- `index.html`: `textarea`, `input[type="text"]`, and `code` backgrounds
  were hardcoded dark hex values (`#0b0f14`) instead of `var(--bg)` --
  latent since the CSS predates the theme toggle, but broke light mode the
  moment it existed (dark input wells against a light page). The primary
  `button`'s text color was also hardcoded dark (`#0d1117`), which is fine
  against dark mode's light-blue `--accent` but low-contrast against light
  mode's more saturated blue -- added a theme-aware `--on-accent` token
  (dark text in dark mode, white in light mode) instead of guessing a
  single accent shade that would look right in both.
- `SECURITY.md` + `scan.js` + `scripts/run_parity.ps1`: corrected a dead
  link/instruction pointing at `WRG-11/wrg-devguard` -- that repo was never
  published standalone (confirmed 404); the canonical `wrg_devguard` source
  lives in a private repository. Docs now say so honestly
  instead of pointing contributors at a nonexistent clone target.
  `scan.js`'s source-line citations for `common.py`'s `match_any`/`line_col`
  were also stale (L34-44/L53-57 claimed, actual L42-52/L74-78) -- corrected
  after re-verifying byte-identical parity (9/9 findings) against the
  current canonical source.
- README.md: the WRG-11 ecosystem link for `wrg-sigma-rules` hardcoded
  "68 sigma detection rules" -- that repo has since grown to 73+. Dropped
  the hardcoded count (cross-repo counts can't be self-stamped the way
  `secret_rule_count` is within this repo).

### Maintenance

- ci: bumped `github/codeql-action/init` + `/analyze` 4.36.2 -> 4.36.3,
  grouped so both bump together going forward (#8, #9, #12, #13).
- ci: bumped `actions/checkout` 6.0.3 -> 7.0.0 (#7).
- test: tidied synthetic fixture comment headers; no detection-behaviour
  change. (03948ab)
- ci(security): pinned `codeql-action` / `checkout` workflow refs to commit
  SHAs (0ba02ee #4); `actions/checkout` 4.3.1 -> 6.0.3 (#5).
- ci: added `dependabot.yml` (GitHub Actions + npm, weekly). (8147fad #3)

## [0.1.0] - 2026-05-30

First public POC: a **100% client-side** secret scanner. Paste code or drop
files and it flags leaked API keys, tokens, and private-key blocks **without a
single byte leaving the browser** — a static, dependency-free port of the
`scan-secrets` detection engine.

### Added

- **Client-side secret scanning** (`scan.js`) — 0-byte upload: no `fetch`,
  `XMLHttpRequest`, `WebSocket`, `sendBeacon`, analytics, or external CDN. All
  scanning runs in-browser.
- **Detection rule set grown to 10 rules**, parity-safe with the canonical
  scan engine; same include/exclude logic and line/column reporting.
- **Redacted-by-default output** — every match is reported as `[REDACTED]`;
  raw secret values never enter the results table, the DOM, or any payload.
- **Inline data-URI favicon** for a pristine zero-request Network tab.
- `secret_rule_count` metric markers in the README plus a free GitHub Actions
  workflow to keep the count in sync. (98bf4a3 #2)
- MIT `LICENSE`, `SECURITY.md`, and a CodeQL/Dependabot security setup.

### Notes

- Positioned as a "try-it-now" capability demo of the detection engine, not a
  product.

---

## Releasing

Releases are Git tags with a GitHub release; the latest is `v0.3.0`. Cutting
one needs push rights, so it is a maintainer action and deliberately not
automated. For the next version, replace `X.Y.Z`:

```bash
# from a clean main, with CI green
git tag -a vX.Y.Z -m "devguard-scan X.Y.Z"
git push origin vX.Y.Z

# Actions convention: a moving major tag consumers can follow
git tag -f v0 vX.Y.Z
git push -f origin v0

gh release create vX.Y.Z --title "devguard-scan X.Y.Z" --notes-from-tag
```

The README's Action examples use `@v0`, so moving `v0` is what ships a release
to them.
