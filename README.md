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
skills/                # compat symlinks → config/steps/* (optional for IDEs)
```

Portable role rules are owned by the sibling `skills` repository. Agent prompts
here are workflow adapters: they load the installed role skill, bind its inputs
and named result to workflow artifacts, and emit the orchestrator completion
protocol. They do not use `extends`. Top-level `skills/` only mirrors adapters
for tooling that expects a `skills/` tree.

## JusCode workflows (`t3/`)

`t3/` holds a second, smaller set of workflows for [JusCode / T3 Code](https://github.com/ugudlado/juscode): TypeScript files the JusCode server runs durably. They sit beside the YAML recipes and do a different job.

| | YAML recipes (`config/`) | JusCode workflows (`t3/`) |
| --- | --- | --- |
| Run by | the orchestrator engine, with an agent driving `orchestrator next` | the JusCode server, which stores each step and survives restarts |
| Good at | saying how each step is done: contracts, charters, scenarios, metrics, model routing | waiting on people: approvals, PR merges, schedules, shown on JusCode's Workflows page |
| Works with | any agent that can run a CLI | JusCode only |

Both use the same role skills (`develop`, `explorer`, `developer`, `code-reviewer`, `learner`), so a lesson about how a step should be done belongs in the skill or the step adapter and reaches both. The JusCode workflows do not run the YAML recipes.

| Workflow | What it does |
| --- | --- |
| `quick-fix` | One small change, up to 2 review rounds, PR. Stops if it is not small. |
| `feature` | Plan (no code), your approval, build, up to 3 review rounds, PR. |
| `bugfix` | Root-cause analysis, your approval, minimal fix, review, PR with a "Root cause" section. `"hotfix": true` skips the approval when the bug reproduced. |
| `weekly-learnings` | Mondays 10:00: reads the week's runs, proposes changes to these files, the recipes' step adapters and the skills, and opens PRs for what you approve. Logged in `docs/workflow-learnings.md`. |

Before creating anything, `quick-fix`, `feature` and `bugfix` check whether the work is already in flight: an open PR or remote branch that names the ticket, or a ticket that has left its unstarted state. If so the run stops and says what it found; `"force": true` in the input goes ahead anyway. A ticket you already moved to In Progress yourself also stops the run; `force` skips the whole check. Unpushed work on another machine only shows through the ticket's state.

They are repo-agnostic: every run takes the repo as input and works in `<repo>/.tmp/worktrees/<name>`, removed with its branch after the PR merges. How each step is done comes from the repo itself: the worktree restores the skills its `skills-lock.json` pins, and the ship step runs the checks its `AGENTS.md` lists. So the workflows live here, once, and each repo pins its skills.

Before it creates the worktree, each workflow checks that the repo's default branch pins the skills its briefs name (`quick-fix`: develop, code-reviewer; `bugfix`: those plus explorer, developer; `feature`: those plus designer, design-reviewer). If one is missing, the step fails and says which. Add it to the lock, merge, and resume the run. `ux-designer` (feature, UI changes only) isn't required.

To run the same workflows on every machine, install one ref (a tag, for a team) as plain copies:

```sh
bin/install-t3-workflows t3-v1          # copy t3/ at that ref into ~/.t3/workflows (default ref: origin/main)
bin/install-t3-workflows --check t3-v1  # exit 1 unless that ref is what's installed
bin/link-t3-workflows                   # or, to edit them: link t3/*.ts to this checkout
juscode workflow start feature --key jus-150 \
  --input '{"project":"/path/to/repo","task":"...","name":"short-name","ticket":"JUS-150"}'
```

Workflows must be on in JusCode (Settings → Labs). `t3/lib/dev.ts` holds the shared steps; a change there needs `juscode service restart`, and so does the first install over links (the install says when). The install leaves files it didn't put there alone, and removes workflows an earlier install added that the new ref no longer has; it records what it installed in `~/.t3/workflows/.installed`. Switching back to links removes the installed `lib/` and the stamp (restart JusCode then); an installed workflow the checkout doesn't have stays until you delete it. A workflow that only makes sense for one repo stays in that repo's `.t3/workflows/` (Jusplay's `mobile-release`).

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
