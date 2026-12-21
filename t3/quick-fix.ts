// Quick fix: one small change in any repo → review → PR. One file and about 20 lines, no new
// dependency (the develop skill's "Small changes"); anything bigger stops and points to
// `feature` or `bugfix`.
//
//   juscode workflow start quick-fix --key <run name> \
//     --input '{"project":"/path/to/repo","task":"...","name":"short-name","ticket":"JUS-150"}'
import {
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

const { workflow, agent, title, stop } = T3;

workflow(
  "quick-fix",
  { version: 3, payload: Task },
  Effect.fn(function* (p) {
    const { repo, slug, branch } = names("bugfix", p);
    yield* title(`Quick fix (${repo}): ${p.ticket ?? p.name ?? p.task}`.slice(0, 200));
    yield* inFlight(p, branch);
    const wt = yield* worktree(p.project, slug, branch, ["develop", "code-reviewer"]);
    const built = yield* agent("fix", {
      project: p.project,
      model: SONNET,
      title: `Quick fix ${branch}`,
      timeout: "2 hours",
      returns: Schema.Struct({
        escalate: Schema.Boolean,
        reason: Schema.String,
        criteria: Schema.Array(Schema.String),
      }),
      brief: `${context(wt, branch, p)}

Follow the develop skill's "Small changes" path: criteria, understand, implement, run the
checks. Do not commit. If it needs more than one file and about 20 changed lines, a new
dependency, a migration or a design decision, stop: submit escalate=true and why.`,
    });
    if (built.value.escalate) {
      return yield* stop(`too big for a quick fix (${built.value.reason}); run "feature" or "bugfix"`);
    }
    const open = yield* reviewLoop(p, wt, branch, built.value.criteria, built.thread, 2);
    const shipped = yield* ship(built.thread, open);
    yield* afterMerge(p.project, slug, wt, shipped.value.pr, [branch]);
    return shipped.value;
  }),
);
