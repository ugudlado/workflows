// Weekly learnings: every Monday at 10:00, read the week's workflow runs (every workflow on
// this server, in every repo), propose changes to the workflow files and the skills, and open
// PRs for the ones you approve. A Monday the machine is off is skipped; start it by hand:
//
//   juscode workflow start weekly-learnings --key <date> --input '{"scheduledAt":"<ISO time>"}'
import * as os from "node:os";
import * as path from "node:path";
import { OPUS, afterMerge, worktree } from "./lib/dev.ts";

const { workflow, step, agent, ask, title, stop, skip, runs, daily, Tick } = T3;

// Where these workflow files and the learnings log live, and where the role skills live.
const WORKFLOWS = path.join(os.homedir(), "code/workflows");
const SKILLS = path.join(os.homedir(), "code/agent-skills");

const Proposal = Schema.Struct({
  target: Schema.Literals(["workflow", "skill", "docs", "followup"]),
  change: Schema.String,
  evidence: Schema.String,
});

workflow(
  "weekly-learnings",
  {
    version: 2,
    payload: Tick,
    triggers: [daily("10:00", { weekdays: [1] })],
    asks: { learnings: "Apply learnings" },
    concurrency: 1,
  },
  Effect.fn(function* (tick) {
    const day = tick.scheduledAt.slice(0, 10);
    const since = new Date(Date.parse(tick.scheduledAt) - 7 * 24 * 3600 * 1000).toISOString();
    yield* title(`Workflow learnings, week to ${day}`);
    const week = yield* step(
      "runs",
      {
        returns: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            workflow: Schema.String,
            title: Schema.String,
            status: Schema.String,
            detail: Schema.String,
          }),
        ),
      },
      Effect.map(runs({}), (all) =>
        all
          .filter((r) => r.workflow !== "weekly-learnings" && (r.startedAt ?? "") >= since)
          .map((r) => ({
            id: r.id,
            workflow: r.workflow,
            title: r.title ?? "",
            status: r.status,
            detail: r.detail ?? "",
          })),
      ),
    );
    if (week.length === 0) return yield* skip("no workflow runs this week");

    const learned = yield* agent("learn", {
      project: WORKFLOWS,
      model: OPUS,
      title: `Workflow learnings ${day}`,
      timeout: "3 hours",
      returns: Schema.Struct({ summary: Schema.String, proposals: Schema.Array(Proposal) }),
      brief: `Review this week's JusCode workflow runs and propose improvements. Change no files.

Runs (JSON): ${JSON.stringify(week)}

For each run read: \`juscode workflow show <id> --json\` (steps, retries, pauses, questions and
answers), the threads its agent steps ran in, its PR (review comments, what the owner changed
or rejected) and the logs in ~/.t3/workflow-logs/. Then load the learner skill and apply it.
Look for: steps that failed, looped or timed out; review findings that repeat across runs;
plans or root causes the owner sent back; gates that added nothing; time lost to setup.

Read ${WORKFLOWS}/docs/workflow-learnings.md first (if it exists) and do not repeat what it
already holds. Each proposal names its target: "workflow" (a file in ${WORKFLOWS}/t3, a recipe or step
adapter under ${WORKFLOWS}/config when the lesson is about a step's charter, or a repo's own
.t3/workflows file, named), "skill" (a skill in ${SKILLS}, named), "docs" (a repo's
AGENTS.md or docs, named) or "followup" (needs product or infrastructure work, not a rule).
Give the exact change and the run evidence for it. Prefer a narrow fix to a new general rule;
no evidence, no proposal. Submit a summary and the proposals.`,
    });
    if (learned.value.proposals.length === 0) return yield* stop("nothing worth changing this week");

    const answer = yield* ask("apply", {
      kind: "learnings",
      title: `${learned.value.proposals.length} workflow improvements from ${week.length} runs. Apply them? (Give a reason to pick or change some.)`,
      choices: ["Apply", "Skip"],
      data: learned.value,
      timeout: "6 days",
    });
    if (Option.isNone(answer) || answer.value.choice !== "Apply") {
      return yield* stop("learnings not applied");
    }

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
Run each repo's checks, commit, push and open the PRs. Never merge. Submit this repo's PR URL
as pr and the others as otherPrs.`,
    });
    yield* afterMerge(WORKFLOWS, slug, wt, applied.value.pr, [branch]);
    return applied.value;
  }),
);
