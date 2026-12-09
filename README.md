# opencode-lint

Reads your local OpenCode sessions and tells you where the agent uses the wrong
shell command. `grep` 7 343 times when `rg` was installed, `find -name` 4 929
times when a glob would do, `cd x && cmd` 20 318 times when the shell tool takes
a working directory.

It is deterministic. Same database, same numbers, no model call, no API key, no
telemetry. It counts, it ranks, it explains.

## What it reads

OpenCode stores every session in SQLite at `~/.local/share/opencode/opencode.db`.
Each tool call is one row in `part`, with the command in `data`. The tool reads
that table, keeps the **first token** of each command, and discards the rest.

That last part is the safety property: no command line, no argument, no
credential ever reaches the report. Only names and counts do, so a report is
safe to paste in an issue.

## Run it

```bash
node bin/opencode-lint.mjs
```

```
69 245 calls, 3 542 sessions, 71 findings
  high   grep         7343  rg
  high   find         4929  fd / glob
  medium ls           2972  glob / eza
  ...
wrote out/index.html and out/report.json
```

It writes two files: `out/index.html`, a single self-contained page with a
sortable table and bars, and `out/report.json` for anything else. No network,
no dependencies, no build step.

Options:

| Flag | Effect |
| --- | --- |
| `--db <path>` | read another SQLite file, same schema |
| `--from <json>` | read a records file instead of a database, for tests and demos |
| `--out <dir>` | where the two output files go, default `out` |
| `--rules <json>` | another rule file, default `rules.json` |
| `--title <text>` | page title |

A full scan of an 8 GB database takes about 4 seconds. Almost all of it is
SQLite reading the table, not the analysis: the counting pass is 89 ms.

## How it decides

Three findings, each computed from counts, never from a guess:

| Kind | Rule | Default |
| --- | --- | --- |
| `substitution` | the first token has a known replacement and is used often enough to matter | 0.5 % of all calls |
| `error-rate` | a command fails often enough that its flags are wrong | 20 % of 50 or more calls |
| `repeat` | the same command appears three times or more inside one session, in enough sessions to matter | 3 repeats, 0.5 % of sessions |

A call still in flight when the session ended has status `running`. It counts as
a call, never as a failure.

Thresholds live in `rules.json`. Nothing else in the code knows about `grep` or
`rg`.

## Teach it a new replacement

Open `rules.json`, add one row under `alternatives`, done. No build, no release,
no test to update.

```json
"grep": { "alt": "rg", "why": "ripgrep skips ignored files and is faster" }
```

`wrappers` is the list of prefixes to look through before taking the first
token. It holds `sudo`, `env`, `nice`, and `rtk`, because a wrapper would
otherwise hide every command behind it.

## What it does not do

- It does not price anything, and it does not show a usage dashboard. Use
  `oc-stats` for tokens and spend, or `ccusage opencode daily --json` for a
  scriptable figure.
- It is OpenCode-only. It does not read Claude Code JSONL, Codex logs, or shell
  history yet. The analysis is pure, so a new reader is one file next to
  `src/sqlite.mjs`.
- It does not call a model. The "why" text is written by a human, once.

## Development

```bash
npm test        # node:test, no dependencies
npm run demo    # regenerate docs/ from the sample dataset
```

CI runs the tests on Node 22, 24 and 26. The Pages workflow rebuilds `docs/`
from `examples/sample.json` on every push to `main`, so the published page
never contains real session data.

## Next

```bash
git clone https://github.com/vasilvestre/opencode-lint
cd opencode-lint
node bin/opencode-lint.mjs
```
