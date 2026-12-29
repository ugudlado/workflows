# Working on workflows (for agents)

workflows is a content pack for the [orchestrator](https://github.com/ugudlado/orchestrator) engine: workflow recipes (`feature`, `bugfix`, `quick-fix`, `dev`, `paperclip`, `ask`, `research`, `review`, `general`, `learn`), step contracts, and step-owned adapters (`SKILL.md` charters plus scenarios and metrics). The repo is mostly YAML, Markdown and shell scripts, with a pytest suite that runs against an engine checkout. Portable role skills live in `ugudlado/agent-skills`, not here. [README.md](README.md) is the full guide (layout, tool bindings, protocol v2, install into a consumer repo, plugin publishing).

## Commands

There is no package manifest outside `roam/`. The engine owns the tooling, so tests run from an orchestrator checkout (`~/code/orchestrator`, `uv sync --extra dev` once).

| What | Command |
| --- | --- |
| Lint | none |
| Types | none |
| Tests | `cd ~/code/orchestrator && .venv/bin/python -m pytest <this-worktree>/config/tests -q` (the CI gate); `for f in config/tests/*.sh; do bash "$f"; done` is advisory (some fail today) |
| Validate a recipe | `orchestrator validate-workflow --json` on a file in `config/workflows/` |
| Smoke a pull | `orchestrator config pull "$PWD" smoke-test --repo .tmp/<dir>`, then `orchestrator doctor` there |
| Canary | `canary/run.sh` (runs every `run:` step against a throwaway git fixture; needs `PyYAML` and an engine checkout via `ORCHESTRATOR_ENGINE_SRC`) |
| JusCode workflows | `t3/*.ts` (see README "JusCode workflows"); `bin/install-t3-workflows <ref>` copies them at one ref into `~/.t3/workflows/` (`--check` compares), `bin/link-t3-workflows` links them for live editing, and the server log (`~/.t3/userdata/logs/server.trace.ndjson`, "Workflows registered") shows what loaded |
| JusCode workflow tests | `JUSCODE_SRC=<juscode checkout, installed> node --test t3/test/workflows.test.ts` after any change in `t3/`; `node t3/test/picks.ts` too after a change in `t3/lib/types.ts` (asks the real model through the `claude` login). Not in CI: put the results in the PR |
| JusCode workflow skills | `bin/sync-t3-skills <commit>` rewrites `t3/lib/skills/` from `ugudlado/agent-skills`; never edit those copies |
| Pi Roam workflow | `roam/task.yaml` (see README "Pi Roam workflow"). In `roam/`: `npm ci`, `node convert.mjs` writes `dist/task.js`, `THERMOLOOP_SRC=<thermoloop checkout> sh run-tests.sh` after any change (needs `~/code/agent-skills` or `AGENT_SKILLS`). Not in CI: put the results in the PR |
| Pi Roam page | `roam/needs-you/`, a plugin with its own `package.json`: `npm ci`, `npm run check`, `npm test` (needs `THERMOLOOP_SRC`, `CHROMIUM_BIN` and free local ports; `WORKFLOWS_SRC=<this worktree>` also holds its words and steps against `roam/`). Not in CI: put the results in the PR |
| Pi Roam board | `roam/projects/`, a plugin with its own `package.json` (Node 26.15.1 or newer): `npm ci`, `npm run check`, `npm test`, `npm run look` (needs `CHROMIUM_BIN` and free local ports). Not in CI: put the results in the PR |
| Build / Dev | none (releases build plugins with `orchestrator pack`, see README) |

## Read before you change

- **What it is for and its rules:** [PRODUCT.md](PRODUCT.md).
- **How it's built (pack layout, step contracts, bindings, models, release):** [docs/architecture.md](docs/architecture.md).
- **Decisions, upkeep log and known gaps:** [docs/setup-notes.md](docs/setup-notes.md).
- **Driver protocol details for scenario learning and artifacts:** [config/DRIVER.md](config/DRIVER.md). Model routing: `config/models.yaml`. Tool bindings: `config/bindings.example.yaml`.

## Rules

- CI (`.github/workflows/ci.yml`) clones the engine (`ORCHESTRATOR_REF`) and runs the pytest suite in `config/tests`; the shell tests are non-blocking. A nightly canary and a tag-triggered plugin publish also exist. Run the pytest suite locally before you push or merge.
- Agent steps keep `prompt: SKILL.md` colocated with their charter, metrics and scenarios. Script steps use `run: script.sh` (or shared `config/lib/…`) with no fake prompt. Workflow YAML lists step ids only; contracts live in `config/steps/<id>/contract.yaml`. Don't use `extends`, and don't copy portable role rules into a step: the adapter tells the agent to read the installed role skill and binds its result to workflow files.
- `config/` is the source of truth for workflows (README, "The common set"): add or change one here, never only in a host (`t3/`, Kittu, the Pi plugin). `roam/task.yaml` is the one exception: a trial of one workflow in place of the set (docs/setup-notes.md, 2026-12-29).
- Step model choice lives in `config/models.yaml` (`step_models`), never in a contract's `model:` (the engine rejects it).
- `skills/<alias>` are tracked compat symlinks to `config/steps/<id>`; keep them in step when a step is renamed. Role aliases: designer=design, code-reviewer=code-review, design-reviewer=design-review, developer=implement, ux-designer=ux-design, ux-reviewer=ux-critique; explore and diagnose share explorer; learn keeps its name.
- GEPA run output (`**/runs/`) is git-ignored; don't commit it or rely on it in contracts.
- Do smoke tests in the repo's git-ignored `.tmp/`. A remote `config pull` runs this pack's shell scripts against the target tree, so keep scripts free of destructive side effects and secrets.

<!-- shared-rules:start v=2a2a7c56 (synced from Hawkeye skills/project-setup/agent-files/shared-rules.md; edit it there) -->
## Shared rules (every project)

Every repo carries the same copy of this section: how this codebase is documented and changed. Don't edit it here: change the source in Hawkeye (`skills/project-setup/agent-files/shared-rules.md`) and sync it to the repos with `pnpm agent-files`.

### Project docs

Every repo has the same docs, and `AGENTS.md` links them under **Read before you change**:

- `PRODUCT.md`: what the product is, who it's for, what it must and must never do. Product truth; read it before changing behaviour.
- `docs/architecture.md`: how it's built: layers and where code goes, data flow, storage, integrations, and the decisions behind them.
- `docs/setup-notes.md`: decisions about tooling, the upkeep log, known gaps.
- `README.md`: how a person runs it.

When a change alters what one of these says, update it in the same PR. Keep `AGENTS.md` to what an agent needs every session and link the rest. `AGENTS.md` is the repo's only agent instruction file; there is no `CLAUDE.md`.

### Changing the code

- Keep the main checkout on `main` with no uncommitted changes. Do branch work in a worktree inside the repo's own `.tmp/` folder (`git worktree add .tmp/<slug> -b <branch>`; `.tmp/` is git-ignored).
- Commit, push, open or merge a PR only when asked. Run the repo's checks (the Commands above) before calling a PR ready; when the repo has no CI, paste the local results in the PR.
- After a merge, delete the branch locally and on `origin`. When cleaning up, compare a branch's content with `main`: `git branch --merged` misses squash merges.
- Secrets are never printed, logged or committed. Keep `.env*` ignored and an `.env.example` instead.
<!-- shared-rules:end -->
