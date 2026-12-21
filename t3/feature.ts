// Feature: the develop skill's full flow in any repo, with a human plan gate.
// plan (no code) → you approve, revise or stop → build → review, up to 3 rounds → PR.
//
//   juscode workflow start feature --key <run name> \
//     --input '{"project":"/path/to/repo","task":"...","name":"short-name","ticket":"JUS-150"}'
import {
  OPUS,
  SONNET,
  Task,
  afterMerge,
  context,
  inFlight,
  names,
  reviewLoop,
  ship,
  worktree,
} from "./lib/dev.ts";

const { workflow, agent, ask, title, stop } = T3;

const Plan = Schema.Struct({
  criteria: Schema.Array(Schema.String),
  summary: Schema.String,
});

workflow(
  "feature",
  { version: 3, payload: Task, asks: { plan: "Approve plan" } },
  Effect.fn(function* (p) {
    const { repo, slug, branch } = names("feature", p);
    yield* title(`Feature (${repo}): ${p.ticket ?? p.name ?? p.task}`.slice(0, 200));
    yield* inFlight(p, branch);
    const wt = yield* worktree(p.project, slug, branch, ["develop", "explorer", "designer", "design-reviewer", "developer", "code-reviewer"]);

    let plan = yield* agent("plan", {
      project: p.project,
      model: OPUS,
      title: `Plan ${branch}`,
      timeout: "3 hours",
      returns: Plan,
      brief: `${context(wt, branch, p)}

Run the develop skill's stages 1 to 4 only: criteria, understand (explorer), plan (ux-designer
first for a UI change, then designer), plan review (design-reviewer, in a fresh subagent on Fable).
Check the work against PRODUCT.md. Change no code. Write the plan to ${wt}/.tmp/plan.md
(git-ignored). Submit the acceptance criteria and a summary of the plan in a few lines.`,
    });
    for (let i = 1; ; i++) {
      const answer = yield* ask(`approve-plan-${i}`, {
        kind: "plan",
        title: `Build this plan for ${branch}? (${wt}/.tmp/plan.md)`,
        choices: ["Build it", { value: "Revise", requireReason: true }, "Stop"],
        data: plan.value,
        timeout: "14 days",
      });
      if (Option.isNone(answer) || answer.value.choice === "Stop") {
        return yield* stop(`plan not approved; worktree kept at ${wt}`);
      }
      if (answer.value.choice === "Build it") break;
      if (i === 3) return yield* stop(`plan revised twice already; take it over by hand (${wt}/.tmp/plan.md)`);
      plan = yield* agent(`plan-${i + 1}`, {
        thread: plan.thread,
        timeout: "2 hours",
        returns: Plan,
        brief: `The owner wants the plan revised: ${answer.value.reason ?? "(no reason given)"}\nUpdate ${wt}/.tmp/plan.md, re-run the plan review, and submit again.`,
      });
    }

    const built = yield* agent("implement", {
      project: p.project,
      model: SONNET,
      title: `Build ${branch}`,
      timeout: "4 hours",
      brief: `${context(wt, branch, p)}

The approved plan is ${wt}/.tmp/plan.md. Load the developer skill and implement it task by
task in plan order, verifying each task as the plan says. Do not commit. Reply with what
changed and the check results.`,
    });
    const open = yield* reviewLoop(p, wt, branch, plan.value.criteria, built.thread, 3);
    const shipped = yield* ship(built.thread, open);
    yield* afterMerge(p.project, slug, wt, shipped.value.pr, [branch]);
    return shipped.value;
  }),
);
