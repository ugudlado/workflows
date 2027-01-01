# workflows

Workflow schemas, step contracts, and step-owned agent adapters for the
[orchestrator](https://github.com/ugudlado/orchestrator) engine.

Formerly published as `workflow-config`; the GitHub repo is now
[`ugudlado/workflows`](https://github.com/ugudlado/workflows).

## Layout

```text
config/
  workflows/           # feature.yaml, bugfix.yaml, dev.yaml, …
  steps/<id>/
    contract.yaml      # prompt: SKILL.md  |  run: script.sh
    SKILL.md           # agent steps only: thin wrapper over an installed role skill
    metrics.md
    scenarios/
    …
  lib/
  models.yaml
t3/                    # workflows for JusCode
roam/                  # one workflow for Pi Roam (trial), the page for its runs (needs-you/) and a project board (projects/)
skills/                # compat symlinks → config/steps/* (optional for IDEs)
```

Portable role rules are owned by the sibling `skills` repository. Agent prompts
here are workflow adapters: they load the installed role skill, bind its inputs
and named result to workflow artifacts, and emit the orchestrator completion
protocol. They do not use `extends`. Top-level `skills/` only mirrors adapters
for tooling that expects a `skills/` tree.

## The common set

`config/` is the source of truth for workflows: which there are, their steps and gates. A workflow names no model: whoever drives it
picks one per step from what it has (`models.yaml` is only the standalone driver's choice). Change one here, and let every
host read it from here; a host adds only how it runs a step and shows it. Each kind of work in `t3/lib/types.ts`, which JusCode and Kittu pick
from, has a recipe of the same name:

| Recipe | For | Stops for you |
| --- | --- | --- |
| `ask` | one question, answered with sources | when the question is unclear |
| `research` | many sources weighed into a report | storyline |
| `review` | one pull request, read and never run | before the comment is posted |
| `general` | any other job | plan |
| `quick-fix` | a small, fully specified change | if it is bigger than that; pull request; merged |
| `feature` | something new or changed on purpose | design; pull request; merged |
| `bugfix` | something that should work and doesn't | design; pull request; merged |
| `dev` | not sure which: picks feature, fix, hotfix or quick | by its path |
| `learn` | nightly: what finished runs teach | never |
| `paperclip` | `dev` for an agent that holds its own workspace and forge | by its path |

Who runs them:

- **Pi** runs these files as they are, through the `trader.orchestrator` plugin.
- **The orchestrator's own driver and Studio** run them too.
- **JusCode** still runs its own TypeScript copies in `t3/`, and **Kittu** its own path in `apps/core/src/coordinator/workflow.ts`. They
  share the kinds of work, not yet the steps, so a change here does not reach them. Don't add a workflow there: add it here.
- **Pi Roam** runs its own single workflow, `roam/task.yaml`: a trial, see "Pi Roam workflow".

## JusCode workflows (`t3/`)

`t3/` holds a second, smaller set of workflows for [JusCode / T3 Code](https://github.com/ugudlado/juscode): TypeScript files the JusCode server runs durably. They sit beside the YAML recipes and do a different job.

| | YAML recipes (`config/`) | JusCode workflows (`t3/`) |
| --- | --- | --- |
| Run by | the orchestrator engine, with an agent driving `orchestrator next` | the JusCode server, which stores each step and survives restarts |
| Good at | saying how each step is done: contracts, charters, scenarios, metrics, model routing | waiting on people: approvals, PR merges, schedules, shown on JusCode's Workflows page |
| Works with | any agent that can run a CLI | JusCode only |

Both use the same role skills (`develop`, `explorer`, `developer`, `code-reviewer`, `learner`), so a lesson about how a step should be done belongs in the skill or the step adapter and reaches both. The JusCode workflows do not run the YAML recipes.

Start with `task` for anything: it picks the workflow, says which and why, and starts it.

```sh
juscode workflow start task --key <run name> \
  --input '{"project":"/path/to/repo","task":"your words, or the ticket'"'"'s text"}'
```

| Workflow | What it does |
| --- | --- |
| `task` | Picks one of the seven below from the text, and asks you when two fit about as well. `"type"` in the input skips the picking. Picked wrong: cancel the run it started and start again with `"type"`. |
| `ask` | Answers a question with its sources; asks one question back when yours is unclear. Changes nothing. |
| `research` | Writes a report with a source for every finding; a second agent opens the sources, up to 2 rounds. The report is `<project>/.tmp/workflows/<name>-<run>/report.md`. |
| `review` | Reads one pull request without checking it out or running its code, shows you the comment, and posts exactly that text if you say so. |
| `general` | Anything else: plan, your approval (always), does the plan and only the plan, a second agent checks the result, up to 2 rounds. |
| `quick-fix` | One small change, up to 2 review rounds, PR. Stops if it is not small. |
| `feature` | Plan (no code), your approval, build, up to 3 review rounds, PR. |
| `bugfix` | Root-cause analysis, your approval, minimal fix, review, PR with a "Root cause" section. `"hotfix": true` skips the approval when the bug reproduced. |
| `weekly-learnings` | Mondays 10:00: reads the week's runs, proposes changes to these files, the recipes' step adapters and the skills, and opens PRs for what you approve. It looks for wrong picks, and for kinds of work that keep landing in `general` and deserve a workflow. Proposals you don't answer in 6 days come back the next Monday. Logged in `docs/workflow-learnings.md`. |

What `task` never decides for you: `"hotfix"` (skips an approval) and `"force"` (skips the check for work in flight) come from your input only. It can pick `quick-fix`, which has no plan approval; its pull request still waits for you, as every one does. The agents that only read (the picker, `ask`, `research`, `review`, `general`'s planner and every checker of those) run in plan mode, in which they hold back from writing. That is the agent's own doing as far as we have seen, not a sandbox (see `docs/setup-notes.md`, 2026-12-24). If an approval shows up in such a thread, decline it.

The types and the picking text are in `t3/lib/types.ts`, without anything of JusCode in it, so another tool can pick the same way. After a change there, run `node t3/test/picks.ts` (below, "Tests").

Before creating anything, `quick-fix`, `feature` and `bugfix` check whether the work is already in flight: an open PR or remote branch that names the ticket, or a ticket that has left its unstarted state. If so the run stops and says what it found; `"force": true` in the input goes ahead anyway. A ticket you already moved to In Progress yourself also stops the run; `force` skips the whole check. Unpushed work on another machine only shows through the ticket's state.

They are repo-agnostic: every run takes the repo as input, and the ones that change code work in `<repo>/.tmp/worktrees/<name>`, removed with its branch after the PR merges. The ship step runs the checks the repo's `AGENTS.md` lists.

**Skills.** How each step is done comes from our role skills, and they are the same on every machine:

- `t3/lib/skills/` holds copies of the ten role skills from [`ugudlado/agent-skills`](https://github.com/ugudlado/agent-skills) at one commit (`COMMIT`). They are installed with the workflows, so a run doesn't depend on what the machine or the repo has. Kittu's core ships eight of them the same way (all but learner and ux-designer).
- A repo's own copy comes first: in a worktree the one its `skills-lock.json` pins, for `ask` and `review` the one installed in the checkout.
- `quick-fix`, `bugfix` and `feature` follow develop and the skills it names; `ask` uses explorer, `review` code-reviewer and `weekly-learnings` learner. `general` names in its plan the skills it will use, from what the machine and the project have. `research` follows the project's own research or fact-checking skills if it has any; `agent-skills` has none yet.
- Improve a skill in `agent-skills`, then run `bin/sync-t3-skills <commit>` here.

To run the same workflows on every machine, install one ref (a tag, for a team) as plain copies:

```sh
bin/install-t3-workflows t3-v1          # copy t3/ at that ref into ~/.t3/workflows (default ref: origin/main)
bin/install-t3-workflows --check t3-v1  # exit 1 unless that ref is what's installed
bin/link-t3-workflows                   # or, to edit them: link t3/*.ts to this checkout
juscode workflow start feature --key jus-150 \
  --input '{"project":"/path/to/repo","task":"...","name":"short-name","ticket":"JUS-150"}'
```

Workflows must be on in JusCode (Settings → Labs). `t3/lib/dev.ts` holds the shared steps; a change there needs `juscode service restart`, and so does the first install over links (the install says when). The install leaves files it didn't put there alone, and removes workflows an earlier install added that the new ref no longer has; it records what it installed in `~/.t3/workflows/.installed`. Switching back to links removes the installed `lib/` and the stamp (restart JusCode then); an installed workflow the checkout doesn't have stays until you delete it. A workflow that only makes sense for one repo stays in that repo's `.t3/workflows/` (Jusplay's `mobile-release`).

**Tests.** Both run by hand; CI has no JusCode.

```sh
# every workflow in JusCode's real engine with stand-in agents, about 10 s
JUSCODE_SRC=~/code/juscode node --test t3/test/workflows.test.ts
# the picking text with the real model, through the claude CLI's login, about 1.5 min
node t3/test/picks.ts
```

`JUSCODE_SRC` is a checkout of `ugudlado/juscode` with its packages installed (`pnpm install --frozen-lockfile`). `picks.ts` asks the model to pick for each request in `t3/test/picks.json` and prints the misses. When a pick was wrong in real use, add the request there (without names or private details) before changing the text.

## Pi Roam workflow (`roam/`)

One workflow, `task`, for any work in a repository, run by [Thermoloop](https://github.com/Vzlentin/thermoloop) on Pi Roam. It is a trial of one workflow in place of the set above: fewer agents and at most one approval, with both reviews kept.

| # | Step | Who | Does |
| --- | --- | --- | --- |
| 1 | `plan` | Opus | reads the code, says what kind of work it is, and writes the one text of that kind |
| 2 | `check-answer` | Fable | only for a report: checks its claims against their sources |
| 3 | `plan-review` | Fable | only for a change: reviews the plan |
| 4 | `approve-plan` | you | yes, stop, or what to change |
| 5 | `build` | Sonnet | builds the whole plan with its tests |
| 6 | `check` | the script | commits, and runs the repository's own checks |
| 7 | `review` | Fable, two at the same time | `review` reads the code, `verify` checks each acceptance criterion with a command run now; both must pass the same commit, and the builder gets the findings of both in one round |
| 8 | `ship` | the script | rebases, checks again if that changed something, pushes the reviewed commit, opens a draft pull request; with no `gh` login, ends "Ready to push" instead |

`plan` picks the kind: `answer` (ends there), `report` (step 2, then ends), `quick` (at most 3 files and 40 lines, which the script counts: steps 5 to 8, no approval) or `change` (steps 3 to 8; bugs too). Before each step with an agent the run waits until the machine has 2.1 GB of free memory (`MEMORY` in `flow.js`; not measured on a Mac), and asks you after half an hour. When a step's agents have ended, the script stops what they left running, such as a test server (Linux only): programs that have no terminal and no parent any more, and whose environment names the run's folder. Nothing here merges. Work outside a repository, and posting a review on somebody's pull request, are not in it.

- `task.yaml`: the steps with their charters. `flow.js`: what runs them. `convert.mjs`: puts both and the role skills of `ugudlado/agent-skills`, at the commit it names, into one file.
- Build: clone `ugudlado/agent-skills` to `~/code/agent-skills` (or name its folder in `AGENT_SKILLS`), then `cd roam && npm ci && node convert.mjs`.
- Install: copy `dist/task.js` to `.workflows/scripts/` of the repository. That repository's clone needs a Git identity (`user.name`, `user.email`). Without a `gh` login on the machine (the agents' machine has none, on purpose), `ship` pushes nothing: the run ends done with "Ready to push", the reviewed commit and the commands for a person to run from their own clone with their own credentials (nobody logs in on that machine). The steps run on Harnesses' `claude-code` models `opus`, `sonnet` and `fable`; a role with a step's name (`plan`, `check-answer`, `plan-review`, `build`, `review`, `verify`), in the start or in `.workflows/config.json`, gives it another one. With the argument `local`, or in a repository without a remote, the change stays on the machine and no pull request is opened.
- Test: `git clone https://github.com/Vzlentin/thermoloop.git`, then in `roam/`, after `npm ci`, `THERMOLOOP_SRC=<that folder> sh run-tests.sh` (it builds first; 50 tests): the made file in a real Git repository, with stand-in agents and a stand-in `gh`, each command and turn run twice as after a crash. Last passed with Thermoloop `77087cc`.
- `needs-you/`: the Pi Roam plugin with the page for these runs and for chats: one list of threads, New thread with the models of each step, the approval, the live steps, and schedules that start a task or a chat later or again and again. Its own README says how to install and test it.
- `projects/`: a Pi Roam plugin with one board for every project: CI on the default branch and waiting pull requests, read from GitHub with read-only tokens. It has no part in a run. Its own [README](roam/projects/README.md) says how to set it up.

## Tool bindings

Steps name tracker/forge/chat capabilities as roles (`ticket.read`,
`ticket.write`, `forge.pr`), not products. `config/bindings.yaml` is the pack
default (empty: detect at runtime). A team says which product fills a role by
passing its own file with `--bindings` (see `config/bindings.example.yaml`);
later layers win per role. The engine hands each step its bindings in
`payload.bindings` and `ORCHESTRATOR_BINDINGS`; a bound role is used as is, an
unbound one falls back to detection.

## Install into a consumer repo

```bash
uv tool install git+https://github.com/ugudlado/orchestrator.git
cd <your-repo>
orchestrator config pull https://github.com/ugudlado/workflows.git workflows
# or: orchestrator config pull /path/to/workflows workflows --skills
orchestrator doctor
orchestrator feature TICKET-1   # or orchestrator workflows/feature TICKET-1 if ambiguous
```

## Protocol v2

This pack targets [protocol v2](https://github.com/ugudlado/orchestrator/blob/simplify-v2/docs/protocol-v2.md):
typed `contract.yaml` (`kind`, `in`, `out`, `tools`, `side_effects`), gated
writes, and the `start`/`step`/`done` CLI verbs. See that doc for the
contract shape and the CLI protocol; this repo only ships pack content
against it.

**Trust.** A remote pull runs shell scripts and agent charters from this
repo against your working tree, so it must be allow-listed first in
`~/.orchestrator/trust.toml` (or bypassed for CI/dev with
`ORCHESTRATOR_TRUST_ALL=1`) — see the engine README's "Trust a pack source".

**Consuming.** `orchestrator config pull` writes this pack under
`.orchestrator/<pack>/` in the consumer repo, alongside a generated
`config-lock.yaml` (pack identity, source, per-step contract versions —
written by `orchestrator_next/config_pull.py`). Re-pulling the same source
diffs against that lock; `orchestrator config update` refreshes it in place.

**Plugin publishing.** Tagging a release (`v*`) runs
[`.github/workflows/publish-plugins.yml`](.github/workflows/publish-plugins.yml),
which builds both harness plugins from `config/` —

```bash
orchestrator pack --target claude --out dist/orchestrator-claude config
orchestrator pack --target codex  --out dist/orchestrator-codex  config
```

— and attaches them as GitHub release assets and workflow artifacts. The
Claude plugin's `types/` (TypeScript hook typings) is skipped in CI because
no `claude-code.d.ts` is available there; the plugin still works, it just
loses the IDE typecheck. Every push validates every recipe under
`config/workflows/` with `orchestrator validate-workflow --json`
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)), and a nightly
canary ([`.github/workflows/canary.yml`](.github/workflows/canary.yml),
harness at [`canary/run.sh`](canary/run.sh)) exercises every `run:` (exec)
step contract against a throwaway git fixture.
