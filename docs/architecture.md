# workflows: architecture

How the pack is built. The README holds the install, bindings, protocol and publishing detail; this file holds the shape and the reasons. Keep it current in the PR that changes it.

## Overview

The pack is data for the orchestrator engine (`ugudlado/orchestrator`):

```text
config/
  workflows/*.yaml        recipes: ordered step ids only
  steps/<id>/
    contract.yaml         typed contract; `prompt: SKILL.md` (judgment) or `run: script.sh` (exec)
    SKILL.md              thin adapter over an installed role skill (judgment steps)
    metrics.md  scenarios/  evidence for improving the charter
  lib/                    shared shell and Python helpers (forge, progress, state, ticket)
  personas/               persona prompts (synced to Buzz Desktop with bin/sync-persona-prompts)
  models.yaml  pricing.yaml  bindings.yaml  *.example.yaml  DRIVER.md
  tests/                  pytest and shell tests, run against an engine checkout
skills/<alias>            compat symlinks to config/steps/<id> for IDE tooling
canary/run.sh             nightly exec-step exercise
.github/workflows/        ci.yml, canary.yml, publish-plugins.yml
```

## Layers and where code goes

- A recipe lists step ids; everything about a step lives in its folder. Add a step by creating `config/steps/<id>/` with a contract and either a charter or a script, then list it in the recipes that use it.
- Judgment steps are adapters: they tell the agent to read the installed portable skill (from `ugudlado/agent-skills`), then bind its named result to workflow files and completion status.
- Exec steps are scripts that print JSON; shared logic goes in `config/lib/`. Tests for any step go in `config/tests/`.
- Model tiers: `config/models.yaml` maps tier aliases to routes and `step_models` maps step ids to tiers; teams override it with `--models-config` or `~/.orchestrator/models.yaml` (highest layer wins wholesale).
- Tool roles: `config/bindings.yaml` is empty by default; a team passes `--bindings` files, and the engine gives each step its bindings in `payload.bindings` and `ORCHESTRATOR_BINDINGS`.

## Data

No database. State and artifacts belong to the engine: run state under the engine's data, artifacts under `ORCHESTRATOR_ARTIFACTS_DIR` (required by exec steps), code in `WORKTREE_PATH`. A consumer repo gets the pack under `.orchestrator/<pack>/` plus a generated `config-lock.yaml` (pack identity, source, per-step contract versions); `orchestrator config update` refreshes it. GEPA optimiser output lives under `steps/*/runs/` and is git-ignored.

## Integrations

- The orchestrator engine (CLI verbs `start`, `step`, `done`; `validate-workflow`; `pack`; `config pull`).
- `ugudlado/agent-skills` for role skills; `ugudlado/orchestrator` cloned by CI at `ORCHESTRATOR_REF`.
- Trackers and forges through role bindings (backlog, Linear and GitHub appear in the steps and tests); Buzz Desktop for persona prompts.
- Releases: a `v*` tag runs `publish-plugins.yml`, which builds the Claude and Codex plugins with `orchestrator pack` and attaches them to the release.

## Decisions

- Pack content is separate from the engine so recipes and charters change without engine releases.
- Role rules are owned by the skills repo, and steps only adapt them, so a rule changes in one place.
- Steps are folders with colocated metrics and scenarios, so charters can be evidence-tuned (nightly `learn` workflow, `persist-learnings`).
- Models are routed by tier in one file, not per contract.
- Capabilities are roles, so one pack serves teams on different trackers and forges.
- Exec steps are also exercised nightly by a canary against a throwaway git fixture, so script regressions show up without a ticket run (inferred from `canary/run.sh`).
