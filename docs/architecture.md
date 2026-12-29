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
t3/                       workflows for JusCode (below)
roam/                     one workflow for Pi Roam (below)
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

## JusCode workflows (`t3/`)

A second set of workflows, for the JusCode server instead of the orchestrator engine (the README compares the two).

- `t3/<name>.ts`: one workflow per file. `task` is the entry point: it picks a type and starts that workflow by name, so the files don't import each other (JusCode would register an imported workflow twice).
- `t3/lib/dev.ts`: shared steps. `t3/lib/types.ts`: the types of work and the text for picking one, plain data that other tools can use. `t3/lib/skills/`: the role skills the workflows name, copied from `ugudlado/agent-skills` at one commit; a repo's own version wins.
- `t3/test/`: not installed. `workflows.test.ts` drives every file in JusCode's engine, `picks.ts` measures the picking with the real model.
- What asks first: `general` before it does anything, `review` before it posts, `feature` and `bugfix` before they write code. An agent's own result never decides whether `general` or `review` asks. `quick-fix` doesn't ask, and `bugfix` with the owner's `"hotfix": true` doesn't once the bug is reproduced; both end in a pull request, which a person merges. `ask` changes nothing, and `research` writes only its own report (and `.tmp/` into `.git/info/exclude` when the repo doesn't ignore it).

## Pi Roam workflow (`roam/`)

One workflow for Thermoloop on Pi Roam (the README has its steps). `convert.mjs` writes one self-contained script from `task.yaml` (steps as data, charters inside), the role skills at a pinned commit of `ugudlado/agent-skills`, and `flow.js` (the runtime).

- Agents give their texts and values in the reply, and the script keeps them: Claude's file tools reach only the worktree there, and nobody can change a plan after its approval.
- Commits, checks, the size of a `quick` change, rebase and push are the script's, never an agent's word. A review's pass counts for one commit, and that one is pushed.
- Every call can run twice, because Thermoloop repeats an unfinished one after a restart.
- A step with `beside` runs at the same time as the one before it, in the same worktree. Only the turns run at once; Git is read before and after them. If HEAD or a tracked file changed meanwhile, neither verdict counts. The two are one step: for tries, for the person, and on the page.
- `needs-you/` is a Pi Roam plugin and has no part in a run: it reads and answers runs through Thermoloop's contract, a copy of which is in its `vendor/`. Its schedules start runs through the same contract, as the owner who made them. It knows the steps of `task.yaml` and the words of `flow.js`'s questions; its tests hold both against these files.
- `projects/` is a second Pi Roam plugin, apart from the workflow: a board of GitHub repositories. Its server route answers owners of the Pi only, reads GitHub over REST with fine-grained tokens from a 0600 file of the Pi's user, and keeps what it read for 5 minutes. `board.ts` (rows) and `github.ts` (reading) hold the rules; the page has no GitHub access. Fix CI opens a new chat with the problem written in, sent by the person.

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
