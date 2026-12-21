# Setup notes

Decisions about workflows' tooling and checks, the upkeep log, and gaps that are known but not yet fixed. Newest first.

## 2026-12-21: Installing the JusCode workflows at a ref, and the skill check

- Workflows stay in this repo, not copied into each project: JusCode loads workflows from one folder per server (`~/.t3/workflows` or `T3CODE_WORKFLOWS`), one name each, so per-repo copies would drift and two pinned versions of `feature` would collide. Each repo pins how the steps are done instead (`skills-lock.json`, `AGENTS.md`). A workflow only one repo needs stays in that repo's `.t3/workflows/`; JusCode runs workflow files with the server's rights, so link only trusted repos' files, from their main checkout.
- `bin/install-t3-workflows <ref>` copies `t3/*.ts` and `t3/lib/` at one ref instead of linking, so a team installs the same tag. Copies, not links: Node keeps a link's first target, so a link moved to a new version loads the old one until a restart. It never restarts JusCode itself.
- The `worktree` step fails when the default branch's `skills-lock.json` lacks a skill the workflow's briefs name (before, the agent improvised without it). Checked on the lock file, not the installed copies, so a fixed lock merged to main lets Resume go on. `ux-designer` isn't required: many of the owner's repos don't pin it, and `feature` uses it only for UI changes. A repo with no lock, or one missing a required skill, now fails at that step until its lock is fixed (Hawkeye's project-setup audit flags the same gap).

## 2026-12-08: JusCode workflows in `t3/`

- `t3/` holds repo-agnostic JusCode / T3 Code workflows (`quick-fix`, `feature`, `bugfix`, `weekly-learnings`), one file each, with shared steps in `t3/lib/dev.ts`. `bin/link-t3-workflows` links them into `~/.t3/workflows/`. The YAML recipes in `config/` are unchanged; the README says how the two sets divide the work.
- They started at version 2: version 1 was a single Jusplay-only file, and one run of it was still open when they moved here.
- Day-to-day development runs on these JusCode workflows (owner, 2026-12-08). The YAML recipes and the engine stay as they are for use elsewhere. `t3/spikes/orchestrate.ts` is a parked spike of JusCode driving a recipe through `orchestrator next`; it ran the `ask` recipe only.
- Keep the links pointing at the main checkout. The server (Node) remembers where each link first pointed; after a link is moved to another copy, the file fails to load with "no such file" for the old path until `juscode service restart`. To try a change before merging, link the worktree copy under a new file name (`quick-fix-next.ts`), with a higher `version`, and delete that link afterwards. Found 2026-12-08, when links were moved from a worktree to main and the worktree was then removed.
- `quick-fix`, `feature` and `bugfix` (version 3) first check for work already in flight (open PR, remote branch, ticket state) and stop if they find any; `"force": true` overrides. Added after a test run was started on a ticket the owner said already had a PR.
- Nothing checks these files in CI: the repo has no TypeScript tooling, and the files only load inside the JusCode server (its log lists what registered and why a file was refused).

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
