# workflows: product

What the workflows pack is for and the rules it must keep. Inferred from the README, AGENTS.md history and the pack contents unless marked otherwise.

## What it does

The content pack the orchestrator engine runs: it defines how an agent takes a ticket or question through a fixed series of steps (recipes such as `feature`, `bugfix`, `dev`, `paperclip` (the `dev` steps for a Paperclip Dev lead that holds its own forge), `ask`, `research` and a nightly `learn`), what each step reads and writes, which model tier runs it, and what tools it may use. Each judgment step is a thin `SKILL.md` adapter over a portable role skill (design, implement, code review and so on); each script step is a shell script. A team pulls the pack into a repo with `orchestrator config pull`, or installs it as a Claude or Codex plugin built at release time. The repo was formerly named `workflow-config`.

## Users

- The owner, running workflows through the orchestrator CLI in his repos (and agents driving them through the `start`/`step`/`done` protocol).
- Teammates or other repos that consume the pack, binding their own tracker, forge and chat products to the roles the steps name (`ticket.read`, `forge.pr`).
- The engine itself, which loads and validates the pack.

## Must

- Stay valid against the engine's protocol v2: typed contracts (`kind`, `in`, `out`, `tools`, `side_effects`), gated writes, every recipe walkable by `next`.
- Name capabilities as roles (`ticket.*`, `forge.*`, `chat.*`), not products; the default bindings are empty and fall back to runtime detection.
- Keep steps single-purpose, with scenarios and metrics beside their charter so prompts can be improved from evidence.
- Keep artifacts outside the worktree (artifacts dir for outputs, `WORKTREE_PATH` for code).

## Must not

- Duplicate portable role rules from the skills repo, or use `extends`.
- Declare `model:` in a contract.
- Hard-wire one tracker, forge or chat vendor into a step.
- Run destructive commands in exec steps: a remote pull executes them in the consumer's tree (hence the engine's trust allow-list).
- Commit GEPA run output or secrets.

## Not now

- Features of the engine (state, CLI, validation): those belong in `ugudlado/orchestrator`.
- A package manifest or build for this repo, apart from `roam/`'s converter: it ships as files and as plugins built by `orchestrator pack`.
