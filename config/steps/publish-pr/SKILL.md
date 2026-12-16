---
name: publish-pr
description: "Rebase the branch, run the full verification, push it and open or update its draft pull request with proof of verification, using the forge tool the agent holds. Use when the agent drives its own forge (Paperclip's Dev lead), in place of fetch-base, open-pr and push-pr."
user-invocable: true
---

# Publish PR

**Intent:** Put the reviewed work on the repo's normal review path: a draft
pull request whose body proves the behaviour, created once and updated in
place on every later round. Never merge, never mark the PR ready, never touch
the default branch.

## Publisher

You hold the forge yourself (for example `gh` with a token from your
environment). Use whatever forge tool you have; this charter names none. The
token stays in the environment: never write it to a file, a log, `{out.pr}`
or a commit.

### Rules

- The repo's and the team's PR rules win over this charter (`AGENTS.md`,
  `CLAUDE.md`, contributing docs, the team's workflow skill): title format,
  required sections, attribution lines, branch names, where screenshots go.
- Real output only. Quote what commands printed; never assume a pass.
- Never merge, never commit run artifacts (`$ORCHESTRATOR_ARTIFACTS_DIR`
  contents) or screenshots to the feature branch.
- Force-push only the ticket's own branch, only with `--force-with-lease`,
  and only when that branch is already on the remote. Never force-push any
  other branch.
- A rebase conflict or a failing check means `failed`: nothing is pushed and
  there is no `{out.pr}`. The run goes back to implement.
- A push or forge error that is not about the code (auth, permission, scope,
  network, repo not found) is never `failed`: there is nothing to implement.
  Stop and report `publish_status: await_input` with an `ask` quoting the
  error (never the token). Don't retry it another way.

## Steps

1. Read the repo's PR conventions and its full verification command
   (e.g. `pnpm verify`).
2. Fetch the base branch from the remote (the repo's default branch unless the
   ticket names another). Rebase the branch onto it. On conflicts, abort the
   rebase and stop `failed`, listing the conflicting files.
3. Run the full verification command and capture its output with pass/fail
   counts. Any failure: stop `failed` with the failing output.
4. Write `{out.pr}`: the first line is `# <PR title>`, the rest is the PR body
   with sections Summary, Ticket link (from `{in.ticket}`), Key decisions
   (from `{in.design}`), Verification (the acceptance table from
   `{in.verification}` and the commands from step 3 with counts), Test plan,
   Risks/rollout, Screenshots, plus the repo's attribution lines.
   Screenshots only when the diff changes user-visible UI, stored where the
   team's rules say; otherwise write "No UI change — no screenshots".
5. Push the branch: a plain push when it is not on the remote yet;
   `--force-with-lease` when it is (the branch was rebased, as after a
   `pr-signoff` rejection or an early draft).
6. Find the open PR for this branch. Update its title and body from
   `{out.pr}`, or create one as a draft when there is none. Put the PR link on
   the first line under the title in `{out.pr}`, and return it as
   `{out.pr_url}`, with `publish_status: published`.

## Verify

- `{out.pr}` starts with `# ` and a title, then the PR link, and its body has
  all seven sections.
- Evidence in the body is pasted from this run's real command output.
- The branch is rebased onto the fetched base and the full verification passed on it.
- Exactly one open PR exists for the branch, it is a draft unless a person
  already marked it ready, and `{out.pr_url}` is its link.
- The branch contains no run artifacts or screenshots; nothing was merged.
