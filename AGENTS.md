# Working on workflows (for agents)

workflows is a content pack for the [orchestrator](https://github.com/ugudlado/orchestrator) engine: workflow recipes (`feature`, `bugfix`, `dev`, `ask`, `research`, `learn`), step contracts, and step-owned adapters (`SKILL.md` charters plus scenarios and metrics). The repo is mostly YAML, Markdown and shell scripts, with a pytest suite that runs against an engine checkout. Portable role skills live in `ugudlado/agent-skills`, not here. [README.md](README.md) is the full guide (layout, tool bindings, protocol v2, install into a consumer repo, plugin publishing).

## Commands

There is no package manifest. The engine owns the tooling, so tests run from an orchestrator checkout (`~/code/orchestrator`, `uv sync --extra dev` once).

| What | Command |
| --- | --- |
| Lint | none |
| Types | none |
| Tests | `cd ~/code/orchestrator && .venv/bin/python -m pytest <this-worktree>/config/tests -q` (the CI gate); `for f in config/tests/*.sh; do bash "$f"; done` is advisory (some fail today) |
| Validate a recipe | `orchestrator validate-workflow --json` on a file in `config/workflows/` |
| Smoke a pull | `orchestrator config pull "$PWD" smoke-test --repo .tmp/<dir>`, then `orchestrator doctor` there |
| Canary | `canary/run.sh` (runs every `run:` step against a throwaway git fixture; needs `PyYAML` and an engine checkout via `ORCHESTRATOR_ENGINE_SRC`) |
| JusCode workflows | `t3/*.ts` (see README "JusCode workflows"); `bin/link-t3-workflows` links them into `~/.t3/workflows/`, and the server log (`~/.t3/userdata/logs/server.trace.ndjson`, "Workflows registered") shows what loaded |
| Build / Dev | none (releases build plugins with `orchestrator pack`, see README) |

## Read before you change

- **What it is for and its rules:** [PRODUCT.md](PRODUCT.md).
- **How it's built (pack layout, step contracts, bindings, models, release):** [docs/architecture.md](docs/architecture.md).
- **Decisions, upkeep log and known gaps:** [docs/setup-notes.md](docs/setup-notes.md).
- **Driver protocol details for scenario learning and artifacts:** [config/DRIVER.md](config/DRIVER.md). Model routing: `config/models.yaml`. Tool bindings: `config/bindings.example.yaml`.

## Rules

- CI (`.github/workflows/ci.yml`) clones the engine (`ORCHESTRATOR_REF`) and runs the pytest suite in `config/tests`; the shell tests are non-blocking. A nightly canary and a tag-triggered plugin publish also exist. Run the pytest suite locally before you push or merge.
- Agent steps keep `prompt: SKILL.md` colocated with their charter, metrics and scenarios. Script steps use `run: script.sh` (or shared `config/lib/…`) with no fake prompt. Workflow YAML lists step ids only; contracts live in `config/steps/<id>/contract.yaml`. Don't use `extends`, and don't copy portable role rules into a step: the adapter tells the agent to read the installed role skill and binds its result to workflow files.
- Step model choice lives in `config/models.yaml` (`step_models`), never in a contract's `model:` (the engine rejects it).
- `skills/<alias>` are tracked compat symlinks to `config/steps/<id>`; keep them in step when a step is renamed. Role aliases: designer=design, code-reviewer=code-review, design-reviewer=design-review, developer=implement, ux-designer=ux-design, ux-reviewer=ux-critique; explore and diagnose share explorer; learn keeps its name.
- GEPA run output (`**/runs/`) is git-ignored; don't commit it or rely on it in contracts.
- Do smoke tests in the repo's git-ignored `.tmp/`. A remote `config pull` runs this pack's shell scripts against the target tree, so keep scripts free of destructive side effects and secrets.

<!-- shared-rules:start v=246e2137 (synced from Hawkeye skills/project-setup/agent-files/shared-rules.md; edit it there) -->
## Shared rules (every project)

Every repo carries the same copy of this section, so each one works on its own without user-global instructions. Don't edit it here: change the source in Hawkeye (`skills/project-setup/agent-files/shared-rules.md`) and sync it to the repos with `pnpm agent-files`.

### Memory

- Shared memory is **Basic Memory** (MCP server `basic-memory`, project `memory`), used by Claude Code, Codex, pi and Hermes on every machine, so work can move between agents.
- Before starting, search it for this repo (`bm_search`, then `bm_read` or `bm_context`). Recent sessions from other agents are there.
- Save durable facts, decisions and preferences with `bm_write` into `<repo>/notes/` (the git repo's name; a worktree counts as its repo), or `global/notes/` when they aren't tied to one repo. Read first and update an existing note instead of adding a near-duplicate. Session notes are captured automatically; don't write them by hand.
- Decisions and known gaps about this repo's own setup also go in `docs/setup-notes.md`.

### Project docs

Every repo has the same docs, and `AGENTS.md` links them under **Read before you change**:

- `PRODUCT.md`: what the product is, who it's for, what it must and must never do. Product truth; read it before changing behaviour.
- `docs/architecture.md`: how it's built: layers and where code goes, data flow, storage, integrations, and the decisions behind them.
- `docs/setup-notes.md`: decisions about tooling, the upkeep log, known gaps.
- `README.md`: how a person runs it.

When a change alters what one of these says, update it in the same PR. Keep `AGENTS.md` to what an agent needs every session and link the rest.

### How work is done

- A change that ends in a PR follows the `develop` skill. The development skills (`explorer`, `designer`, `design-reviewer`, `developer`, `code-reviewer`, `qa-tester`, `learner`) live in `ugudlado/agent-skills` (`~/code/agent-skills`); improve them there, not in a copy.
- New projects, setup gaps, security reviews and upkeep (PR triage, green checks, branch cleanup) follow Hawkeye's `skills/project-setup` skill.
- Keep the main checkout on `main` with no uncommitted changes. Do branch work in a worktree inside the repo's own `.tmp/` folder (`git worktree add .tmp/<slug> -b <branch>`; `.tmp/` is git-ignored). Repo scratch files go in `.tmp/` too.
- Commit, push, open or merge a PR only when asked. Run the repo's checks (the Commands above) before calling a PR ready; when the repo has no CI, paste the local results in the PR.
- After a merge, delete the branch locally and on `origin`. When cleaning up, compare a branch's content with `main`: `git branch --merged` misses squash merges.
- The repo is self-sufficient: the rules, plugins and MCP servers it needs are declared in it (`AGENTS.md`, `.claude/settings.json`, `.mcp.json`), not in user-global config. `AGENTS.md` is the one instruction file every agent reads; there is no `CLAUDE.md`.
- Skills are installed per repo with `npx skills` and pinned in `skills-lock.json` (committed); `.agents/skills/` and the `.claude/skills/<name>` links are git-ignored. After cloning, and in each new `.tmp/<slug>` worktree (both folders are git-ignored), restore them with `npx -y skills@1.10.0 install -a claude-code codex -y`. Never install skills globally (`-g`).

### Working rules

- When a constraint is ambiguous (units, types, API shape), state your assumption before building.
- Before a destructive or scope-expanding change (deleting files or branches, changing tracked config), say why and check there isn't a smaller fix.
- Check versions, libraries and external APIs in their docs or on the web, not from memory. Before planning tests, check the test tooling is actually installed.
- Secrets are never printed, logged or committed. Keep `.env*` ignored and an `.env.example` instead.
- Flag a security issue outside the task's scope; don't fix it silently.
- If you don't know, say so and say how you'd find out.
- In a sandbox, `gh` and `git push` can fail with a TLS error (`x509: OSStatus -26276`), and tests that bind a local port fail when port binding is blocked. Re-run those outside the sandbox before calling it a bug.

### Communication

- Short by default, conclusions first. No filler. Don't play down technical risk.
- Disagree when you have a reason, and say how sure you are. When something is unclear, ask one focused question.

### Models

- **Opus drives**: it orchestrates, plans, scopes, integrates and makes the decisions.
- **Fable reviews**: plans before implementation, and code and PRs before merge.
- **Smaller models execute**: Sonnet by default, Haiku for mechanical edits, Opus for judgment-heavy execution (cross-cutting refactors, tricky merges, subtle debugging). The driver checks their result (runs the checks, reads the diff) before committing.
<!-- shared-rules:end -->
