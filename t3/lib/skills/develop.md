---
name: develop
description: "Take a software change from request or ticket to a reviewed pull request with evidence for every acceptance criterion, by running the role skills as a pipeline. Use for any feature, bug fix or refactor that should end in a PR. Not for coding one scoped task (use developer)."
---

# Develop

Take one change to a reviewed PR with evidence for every acceptance criterion.

## Stages

**Small change** (one file, about 20 changed lines or fewer including tests
and docs, no new dependency): skip stages 3 and 4, and stage 5's subagents.

"Fresh reviewer" below means a fresh-context subagent on the strongest model.

**Keep going.** Run the stages in order to the end without pausing between
them to ask or report. Stop early only for stage 1's question, when **Policy**
forbids the next step, or when everything left needs a person; then ask for it
all at once.

**Testing.** While implementing, run the tests for what you changed, once
after each task. Run the repo's checks, full test suite included, once on the
final diff, before the goal check. Re-run passing checks only when the diff
has changed since. For a bug that is hard to reproduce, or a risky change such
as a migration, check as much as it needs. The evidence "Done when" asks for
is always required.

1. **Criteria.** Write the acceptance criteria, explicit or implied. If one is
   unclear with no sensible default, ask one question; with no human present,
   record the assumption.
2. **Understand.** `explorer` for a feature or refactor. `debugger`, asked for
   the minimal fix, for a bug.
3. **Plan.** `designer`, after `ux-designer` for a UI change. For a bug, the
   diagnosis and minimal fix are the plan: no `designer`.
4. **Plan review.** `design-reviewer`, fresh reviewer, at most 2 rounds.
5. **Implement.** `developer`, in plan order. Independent tasks may go to
   cheaper subagents. Nothing is committed before Ship. Read every diff
   yourself: a report is a claim.
6. **Review.** `code-reviewer`, fresh reviewer, at most 3 rounds; what is
   still open goes under open issues. For a visible change (screen, page,
   rendered email or chart, CLI output a person reads), also run `qa-tester`
   where a browser is available, in parallel with the review: every changed
   screen after, and before for an existing one, from seeded or test data
   only. Re-run it if a later fix changes what is visible. Missing screenshots
   are a required fix unless the reason is recorded.
7. **Goal check.** See below.
8. **Ship.** Re-run the repo's checks if the diff changed since you last
   ran them, then commit, push, and open the PR with
   `gh pr create --body-file <task folder>/pr-body.md`. Attach screenshots
   with `--attach`, never commit them; if they are missing or can't be
   attached, open a draft that says why. Never merge.
9. **Learn.** `learner`, only when a stage looped, a reviewer found a real
   defect or a human corrected the work.

## Goal check

A fresh reviewer gets the task folder, base ref and worktree, and reads this
section and "Done when". For a small change, or with no subagent available,
run the check yourself and say so in the PR body.

With tools, and trusting no summary, check that every "Done when" line below
holds and that each stage that ran left its result file in the task folder.
Don't repeat the reviews: the role skills' own bars are not re-checked. A line
that does not apply is `n/a` with the reason. Write only the goal-check result
file and answer `pass`, or `retry` with what failed.

On each `retry`: fix; give a code change one more review round (beyond stage
6's three); re-run a failed review or QA once, and QA if the fix changes what
is visible; check again. At most 3 attempts in total. What
still fails goes under open issues and the PR opens as a draft.

## Done when

- The change breaks no rule in the repo's `AGENTS.md` or equivalent.
- Every criterion has evidence from this run: a command with its real output,
  or a screenshot. "Should pass" is not evidence.
- A test added for changed behaviour fails without the change (spot-check one
  in a throwaway worktree at base with only the test copied in).
- The repo's checks ran on the final diff: green, or each failure shown
  pre-existing with evidence.
- The change had a code review and, above the small-change limit, a plan
  review.
- Every review finding is fixed and re-checked, or listed under open issues
  with a reason.
- The diff Ship will commit holds only what the criteria need: no unrelated
  edits, debug code or scratch files.

## Task record

Every stage writes its result to `.tmp/develop/<branch>/` at the root of the
worktree holding the change (`/` in the branch name becomes `-`; the repo's
`AGENTS.md` may name another place). To resume, read it first.

Before the first write, run `git check-ignore -q .tmp/develop`. If it is not
ignored, add `.tmp/` to the file `git rev-parse --git-path info/exclude`
prints, not to `.gitignore`. Commit nothing from it; redact secrets.

| File | Written by |
|---|---|
| `criteria.md` | stage 1: criteria, base ref, stage reached, open issues; updated as evidence comes in |
| `discovery.md` or `diagnosis.md` | `explorer` or `debugger` |
| `ux.md` | `ux-designer` |
| `design.md`, `tasks.md`, `decisions.md` | `designer` |
| `plan-review-<n>.md` | `design-reviewer`, round n |
| `impl-<task>.md` | `developer`, per task (`impl-1.md` with no task list) |
| `review-<n>.md` | `code-reviewer`, round n |
| `qa-run-<n>/` | `qa-tester`, run n (result and screenshots) |
| `goal-check-<n>.md` | goal check, attempt n |
| `pr-body.md` | Ship |
| `learning.md` | `learner` |

## Subagents

- The brief holds only the role skill's name, its inputs, the task-record
  files to read and the one to write. Never paraphrase the skill.
- The subagent loads the skill by name or reads its `SKILL.md`: the folder
  beside this one, or `.agents/skills/` or `.claude/skills/` in the repo
  (in a new worktree, restore them from `skills-lock.json`). If it can't read
  files, paste the `SKILL.md` in.
- It returns the file path and a one-line status. Read the file, not just the
  status. If it can't write, save what it returns unchanged.
- Send a result that misses the skill's Result format back once; then run the
  stage yourself.

## Policy

The repo's `AGENTS.md` or the caller decides commit, push and PR permissions,
where proof is stored, extra gates and where Learn proposals go. When policy
forbids a step, stop before it and report.

## Result

`pr-body.md`, also the run's summary (drop an empty section, except the
criteria and open issues):

```markdown
## Summary
<what changed and why, 1-3 lines>. Closes <ticket>.

## Acceptance criteria
| # | Criterion | Evidence |
|---|---|---|
| 1 | <criterion> | `<command>` → <result>, or screenshot 1 |

## Screenshots
1. <caption>: ![before](./qa-run-<latest n>/before-<slug>.png) ![after](./qa-run-<latest n>/after-<slug>.png)
   (or: not captured, <reason>)

## Reviews
Plan review <verdict>, <n> rounds (or: skipped, small change). Code review
<verdict>, <n> rounds. QA <verdict> (or: not run, <reason>). Goal check
<verdict>, <n> attempts, run by <a fresh reviewer | the main agent, reason>.

## Open issues
- <finding or check>: <reason> (or: none)
```

Report the PR link (or why none was opened), Learn proposals, and the task
folder path.
