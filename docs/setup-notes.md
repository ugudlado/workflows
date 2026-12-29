# Setup notes

Decisions about workflows' tooling and checks, the upkeep log, and gaps that are known but not yet fixed. Newest first.

## 2026-12-30: `roam/projects/`, a project board

- A board like Hawkeye's home, inside Pi Roam, without depending on Hawkeye: the Pi may not reach the tailnet, and the Mac may be asleep. It reads GitHub itself, so it knows nothing of local checkouts or JusCode threads.
- It reads Actions runs, not check runs: a fine-grained token cannot read those. CI from other systems is not shown.
- The tokens are read-only and belong to the Pi's user, not the agents'. Fix CI therefore only starts a chat; what that agent can reach is set up apart.

## 2026-12-29: schedules in the page `needs-you/`

- Own code instead of one of the 37 plugins for scheduling that were found (owner, 2026-12-29): none starts Thermoloop tasks, and none can be asked from a chat on Claude Code without an agent tool. The times come from PedroKlein's Routines (MIT, `vendor/routines/`).
- The plugin now has a server and a worker part, and needs Node 26.15.1 for `Temporal`, as Pi Roam 1.12 itself does.

## 2026-12-29: `roam/`: review and goal check at the same time, and the page

- Code review and goal check are two Fable agents of one step, side by side (owner, 2026-12-29). It costs one more agent a round and saves the time of the shorter one. First live run: plan 30 s, build 18 s, checks 17 s, both reviews 38 s, a draft pull request after about 2 minutes.
- Each step's model can be given at the start, and a change can stay on the machine (`local`, or no remote).
- A step with an agent waits for 2.1 GB of free memory (owner, 2026-12-29): the server has other work, and when it runs out more than the run stops. It is one look for the two reviewers too, because the server's 1.5 GB limit is for all agents together. The number is fixed in `flow.js`; make it a setting when a second server needs another one.
- The page `needs-you/` lives here, because it follows the words and steps of `task`: both change in one pull request. It replaces the Threads plugin of dbachelder on the owner's Pi Roam.
- While a step waits for memory, `task` says `free memory` as the first of its phases to come: it is the only field for it that Thermoloop's list has. The page draws such a step as waiting, not working; Thermoloop's own page shows it as a phase to come, and counts the phases from then on (too few when a step is sent back after it).
- The script stops what a step's agents left running (owner, 2026-12-29). The goal check of a live run left two `node` servers, 110 MB, although its text says to stop what it starts; each such run would add more until every step waits for memory. A program counts as left when its parent has ended, it has no terminal and its environment names the run's folder. So a person's own program goes too if it was started from that folder and has no terminal now. The same holds for a daemon that an agent's command started and that others then use (Gradle, watchman, gpg-agent), for a workflow that somebody starts inside the run's worktree, and, when the run was given a key that itself ends in 8 hex characters, such as a date, for a run whose folder's name contains that key. Not covered: a Mac, a run that was given a key of its own (its folder's name has no hash, and `fix` is also in `fix-2`), a run that is stopped while an agent works, and what the repository's own checks leave.
- Known gaps: the workflow's tests run in Node, not in Thermoloop. One page test timed out once while all files ran at the same time; the cause is not known, and it has passed since.

## 2026-12-29: `roam/`, one workflow for Pi Roam

- One workflow, `task`, instead of a port of the recipes (owner, 2026-12-29: consolidate, cheaper and faster without losing quality, Fable for reviews). It has its own YAML, because the recipes' contracts and artifact folders belong to the orchestrator engine. If the trial holds, decide whether the common set in `config/` follows it; until then the recipes and `t3/` stay as they are.
- Agents: a feature 10 → 4, a bug 7 → 4, a small change 6 → 3. Exploring and designing are one step, and the goal check is part of the code review. The approval before a draft pull request is gone; the merge stays a person's.
- "Make a mistake once" (agent-skills #11) is in: a `pattern` finding needs its copies fixed and a guard in the repository's checks, and the pull request says what to keep.
- Run live on a test repository: a question (19 s), a quick change to a draft pull request (1 min 27 s), and a feature (51 s to the approval, 1 min 26 s from there to the draft). Not seen live: a bug, a repair round, a `pattern` with its guard, a restart in the middle.
- Cheaper is not shown: fewer agents, but on Opus and Fable, and Pi Roam records no real token use.
- Known gaps: without `timeout` on the machine, a check that hangs in a grandchild process is not stopped. If GitHub took a push but refused the pull request, and the change is then built anew, the second push is refused until that branch is deleted (the workflow never forces). A text that holds a line `</file>` is cut there. Runs side by side start from the default branch and don't know of each other, so their pull requests can conflict. A `quick` change is measured once, before its first review.
- Tests run by hand, as for `t3/`: they need Thermoloop and `agent-skills`.

## 2026-12-24: `task`, one entry point for any work

- `task` picks a type and starts it. New types: `ask`, `research`, `review`, `general`. `weekly-learnings` is version 3. `quick-fix`, `feature` and `bugfix` stay at version 3: their steps and results are the same, only the skills they are given changed.
- **Before installing:** no unfinished `weekly-learnings` run on the machine (`juscode workflow list`): version 3 replaces version 2, and JusCode refuses a file that drops a version with unfinished runs. `t3/lib/dev.ts` changed, so restart JusCode after installing; until then it refuses the new files, because they need helpers the old copy in its memory lacks.
- Skills ship with the workflows (owner, 2026-12-24: the workflows should use our skills on the VPS, the Mac and Kittu alike). Before, a run took what it found: the VPS has no skills installed in most projects and falls back to global copies from November, and `research-workflow` and `claim-verification` exist on the Mac only. Now `t3/lib/skills/` holds the role skills from `ugudlado/agent-skills` at one commit, the way Kittu's core does (`apps/core/src/skills`). A repo's own version still wins. In a worktree ours go to `.tmp/skills/`, which git ignores, not to `.claude/skills/`, where a repo that tracks its skills would commit them. This replaces the check of 2026-12-21 that failed a run when the repo didn't pin a skill: the reason for it, an agent improvising without the skill, is gone.
- `bugfix` asked for "the explorer skill in diagnosis mode". `explorer` lost that mode when `debugger` was split off (agent-skills #6), so it now uses `debugger`.
- `research-workflow` and `claim-verification` (`ugudlado/skills`, private) aren't shipped: they need the vault's folders and scripts, write notes and ask questions along the way. A project that has them, as the vault does, is told to follow them as far as they fit.
- The picker returns no confidence number. It names a second type only when the text leaves open which one is meant, and then the owner is asked.
- `task` starts a type by name without a version, and JusCode takes the newest. That isn't documented, so a test holds it.
- `review` reads commits through git, not a checkout: an agent that reads files in a folder can take a `CLAUDE.md` there as instructions, and a pull request can add one.
- Agents that only read run in plan mode. Tried on a scratch server (Sonnet): they read files, run read-only git, open pages and submit a result, and don't write, also when told to. The model declined by itself, so a refusal by the tool was not seen. `approval-required` is no substitute: with Claude settings that allow sandboxed commands, the agent wrote a file without asking.
- The types and the picking text have nothing of JusCode in them, so Kittu can use the same file. How agents are run and who enforces a sign-off stay each tool's own.
- The engine tests use the harness JusCode grades workflow files with (`evals/workflow-authoring/grade.ts`). It is no public API and may move. It has no GitHub, so steps that call it are checked only up to that call.
- Left out: `quick-fix` going over to `feature` by itself, starting from Slack or Linear, reviewing every new pull request by itself.

## 2026-12-21: Installing the JusCode workflows at a ref, and the skill check

- Workflows stay in this repo, not copied into each project: JusCode loads workflows from one folder per server (`~/.t3/workflows` or `T3CODE_WORKFLOWS`), one name each, so per-repo copies would drift and two pinned versions of `feature` would collide. Each repo pins how the steps are done instead (`skills-lock.json`, `AGENTS.md`). A workflow only one repo needs stays in that repo's `.t3/workflows/`; JusCode runs workflow files with the server's rights, so link only trusted repos' files, from their main checkout.
- `bin/install-t3-workflows <ref>` copies `t3/*.ts` and `t3/lib/` at one ref instead of linking, so a team installs the same tag. Copies, not links: Node keeps a link's first target, so a link moved to a new version loads the old one until a restart. It never restarts JusCode itself.
- (Replaced 2026-12-24: missing skills now come with the workflows.) The `worktree` step fails when the default branch's `skills-lock.json` lacks a skill the workflow's briefs name (before, the agent improvised without it). Checked on the lock file, not the installed copies, so a fixed lock merged to main lets Resume go on. `ux-designer` isn't required: many of the owner's repos don't pin it, and `feature` uses it only for UI changes. A repo with no lock, or one missing a required skill, now fails at that step until its lock is fixed (Hawkeye's project-setup audit flags the same gap).

## 2026-12-08: JusCode workflows in `t3/`

- `t3/` holds repo-agnostic JusCode / T3 Code workflows (`quick-fix`, `feature`, `bugfix`, `weekly-learnings`), one file each, with shared steps in `t3/lib/dev.ts`. `bin/link-t3-workflows` links them into `~/.t3/workflows/`. The YAML recipes in `config/` are unchanged; the README says how the two sets divide the work.
- They started at version 2: version 1 was a single Jusplay-only file, and one run of it was still open when they moved here.
- Day-to-day development runs on these JusCode workflows (owner, 2026-12-08). The YAML recipes and the engine stay as they are for use elsewhere. `t3/spikes/orchestrate.ts` is a parked spike of JusCode driving a recipe through `orchestrator next`; it ran the `ask` recipe only.
- Keep the links pointing at the main checkout. The server (Node) remembers where each link first pointed; after a link is moved to another copy, the file fails to load with "no such file" for the old path until `juscode service restart`. To try a change before merging, link the worktree copy under a new file name (`quick-fix-next.ts`), with a higher `version`, and delete that link afterwards. Found 2026-12-08, when links were moved from a worktree to main and the worktree was then removed.
- `quick-fix`, `feature` and `bugfix` (version 3) first check for work already in flight (open PR, remote branch, ticket state) and stop if they find any; `"force": true` overrides. Added after a test run was started on a ticket the owner said already had a PR.
- Nothing checks these files in CI: the repo has no TypeScript tooling, and the files only load inside JusCode (its log lists what registered and why a file was refused). Since 2026-12-24 there are tests to run by hand, see the README.

## 2026-12-02: agent docs

- `AGENTS.md` (repo facts plus the synced shared rules, the only agent instruction file), `PRODUCT.md` and `docs/architecture.md` follow Hawkeye's agent-files standard; `.tmp/` is git-ignored for worktrees. Skills are pinned in `skills-lock.json`.
- The old AGENTS.md text moved: layout and consumer install are covered by `README.md` and `docs/architecture.md`; the editing rules stayed in AGENTS.md. Role skills are now in `ugudlado/agent-skills` (the old text said `ugudlado/skills`).
- `skills/` (tracked compat symlinks to `config/steps/*`) was left as is. `.claude/skills/commit-group` and `find-skills` are in the lockfile from `ugudlado/skills` and `vercel-labs/skills`; they were kept.
- `PRODUCT.md` and `docs/architecture.md` are inferred from the code and README; the owner has not reviewed them.

## Known gaps (not filled on purpose)

- `.claude/settings.json` still enables the retired `agentmemory` plugin and marketplace.
- CI gates only on the pytest suite. About 18 pytest cases and most `config/tests/*.sh` scripts failed on `main` at the time CI was written (old flat step layout); the shell tests run as non-blocking. Triage and re-gate them.
- The README says every push validates each recipe with `orchestrator validate-workflow`, but `ci.yml` has no such step (the pytest suite walks each recipe through `next`).
- No lint or format check for the shell scripts or YAML.
- The canary uses `ORCHESTRATOR_REF: simplify-v2` while CI uses `main`.
