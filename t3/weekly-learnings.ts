// Weekly learnings: every Monday at 10:00, read the week's workflow runs (every workflow on
// this server, in every repo), propose changes to the workflow files and the skills, and open
// PRs for the ones you approve. Proposals nobody answers in 6 days come back the next Monday.
// A Monday the machine is off is skipped; start it by hand:
//
//   juscode workflow start weekly-learnings --key <date> --input '{"scheduledAt":"<ISO time>"}'
import * as os from "node:os";
import * as path from "node:path";
import { OPUS, OUTSIDE, afterMerge, skill, worktree } from "./lib/dev.ts";

const { workflow, step, agent, ask, title, stop, skip, runs, store, daily, Tick } = T3;

// Where these workflow files and the learnings log live, and where the role skills live.
const WORKFLOWS = path.join(os.homedir(), "code/workflows");
const SKILLS = path.join(os.homedir(), "code/agent-skills");

const Proposal = Schema.Struct({
  target: Schema.Literals(["workflow", "skill", "docs", "followup"]),
  change: Schema.String,
  evidence: Schema.String,
});
const Proposals = Schema.Array(Proposal);
const Run = Schema.Struct({
  id: Schema.String,
  workflow: Schema.String,
  title: Schema.String,
  status: Schema.String,
  detail: Schema.String,
});

// Proposals that were asked about and not answered. Read and written inside steps only.
const pending = store.entry("learnings/pending", Proposals);

const DAY = 24 * 3600 * 1000;
// The runs of the last `days` days before `at`, without this workflow's own.
const runsSince = (at: string, days: number, filter: { readonly workflow?: string }) =>
  Effect.map(runs(filter), (all) =>
    all
      .filter((r) => r.workflow !== "weekly-learnings")
      .filter((r) => (r.startedAt ?? "") >= new Date(Date.parse(at) - days * DAY).toISOString())
      .map((r) => ({
        id: r.id,
        workflow: r.workflow,
        title: r.title ?? "",
        status: r.status,
        detail: r.detail ?? "",
      })),
  );

workflow(
  "weekly-learnings",
  {
    version: 3,
    payload: Tick,
    triggers: [daily("10:00", { weekdays: [1] })],
    asks: { learnings: "Apply learnings" },
  },
  Effect.fn(function* (tick) {
    const day = tick.scheduledAt.slice(0, 10);
    yield* title(`Workflow learnings, week to ${day}`);
    const week = yield* step(
      "runs",
      { returns: Schema.Array(Run) },
      runsSince(tick.scheduledAt, 7, {}),
    );
    const kept = yield* step(
      "kept",
      { returns: Proposals },
      Effect.map(pending.get, Option.getOrElse(() => [])),
    );
    if (week.length === 0 && kept.length === 0) return yield* skip("no workflow runs this week");
    const general = yield* step(
      "general-runs",
      { returns: Schema.Array(Run) },
      runsSince(tick.scheduledAt, 60, { workflow: "general" }),
    );

    const learner = yield* skill("learner", WORKFLOWS);
    const learned = yield* agent("learn", {
      project: WORKFLOWS,
      model: OPUS,
      title: `Workflow learnings ${day}`,
      timeout: "3 hours",
      returns: Schema.Struct({ summary: Schema.String, proposals: Schema.Array(Proposal) }),
      brief: `Review this week's JusCode workflow runs and propose improvements. Change no files.

Runs (JSON): ${JSON.stringify(week)}
${
  kept.length === 0
    ? ""
    : `
Proposals from an earlier week that the owner has not answered yet (JSON): ${JSON.stringify(kept)}
Check each one against how things are now. Submit it again, updated, if it still holds, together with
the new ones; drop it if it doesn't, and say so in the summary.
`
}
For each run read: \`juscode workflow show <id> --json\` (steps, retries, pauses, questions and
answers), the threads its agent steps ran in, its PR (review comments, what the owner changed
or rejected) and the logs in ~/.t3/workflow-logs/. Then apply the learner skill below: its bar, not its result format.
Look for: steps that failed, looped or timed out; review findings that repeat across runs;
plans or root causes the owner sent back; gates that added nothing; time lost to setup.
${OUTSIDE}
The same goes for the runs' titles and the proposals above.

${learner}

Two things to look for in how work is picked:
- Wrong picks. A "task" run's result says which type it picked and which run it started. It was wrong
  when the owner chose another type in its question, when the run it started was cancelled or stopped
  as the wrong size or kind, or when the same work was started again with "type". The fix goes to
  ${WORKFLOWS}/t3/lib/types.ts, and the request, without names or private details, into
  ${WORKFLOWS}/t3/test/picks.json with the right type.
- Work without a workflow of its own. These "general" runs are from the last 60 days (JSON):
  ${JSON.stringify(general)}
  Three or more of the same kind are a reason to propose a new workflow for that kind: say what its
  steps, questions and checks would be, and which runs show it.

Read ${WORKFLOWS}/docs/workflow-learnings.md first (if it exists) and do not repeat what it
already holds. Each proposal names its target: "workflow" (a file in ${WORKFLOWS}/t3, a recipe or step
adapter under ${WORKFLOWS}/config when the lesson is about a step's charter, or a repo's own
.t3/workflows file, named), "skill" (a skill in ${SKILLS}, named; the copies in t3/lib/skills follow it with bin/sync-t3-skills), "docs" (a repo's
AGENTS.md or docs, named) or "followup" (needs product or infrastructure work, not a rule).
Give the exact change and the run evidence for it. Prefer a narrow fix to a new general rule;
no evidence, no proposal. Submit a summary and the proposals.`,
    });
    if (learned.value.proposals.length === 0) {
      yield* step("clear-dropped", { returns: Schema.Void }, Effect.asVoid(pending.delete));
      return yield* stop("nothing worth changing this week");
    }

    const answer = yield* ask("approve", {
      kind: "learnings",
      title: `${learned.value.proposals.length} workflow improvements from ${week.length} runs. Apply them? (Give a reason to pick or change some.)`,
      choices: ["Apply", "Skip"],
      data: learned.value,
      timeout: "6 days",
    });
    if (Option.isNone(answer)) {
      yield* step("keep", { returns: Schema.Void }, Effect.asVoid(pending.set(learned.value.proposals)));
      return yield* stop("not answered in 6 days; the proposals come back next Monday");
    }
    yield* step("clear", { returns: Schema.Void }, Effect.asVoid(pending.delete));
    if (answer.value.choice !== "Apply") return yield* stop("learnings not applied");

    const slug = `learnings-${day}`;
    const branch = `feature/${slug}`;
    const wt = yield* worktree(WORKFLOWS, slug, branch);
    const applied = yield* agent("apply", {
      thread: learned.thread,
      timeout: "3 hours",
      returns: Schema.Struct({ pr: Schema.String, otherPrs: Schema.Array(Schema.String) }),
      brief: `The owner approved the proposals${answer.value.reason ? ` with this note: ${answer.value.reason}` : ""}. Apply them:
- Changes to the workflow files go in the worktree ${wt} on branch ${branch}; change nothing in
  the main checkout. When you change a workflow's body, raise its version and keep the old
  version in the file while it has unfinished runs.
- Add a dated entry at the top of docs/workflow-learnings.md in ${wt} (create it if missing):
  what was observed, what changed, and the followups nobody has done yet. Do this even when
  no workflow file changes, so this repo always gets a PR.
- Skill changes go in ${SKILLS}, and changes to another repo go in that repo: each in a
  worktree under its .tmp/worktrees/, as its own PR, following that repo's AGENTS.md.
- When you change t3/lib/types.ts, run \`node t3/test/picks.ts\` in ${wt} before and after. The
  requests you added must be picked right, and no other may newly fail; run a new miss three times
  (\`node t3/test/picks.ts <its number>\`) to tell a real one from chance. Put both results in the PR.
Run each repo's checks, commit, push and open the PRs. Never merge. Submit this repo's PR URL
as pr and the others as otherPrs.`,
    });
    yield* afterMerge(WORKFLOWS, slug, wt, applied.value.pr, [branch]);
    return applied.value;
  }),
);
