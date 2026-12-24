// Bug fix or hotfix in any repo: root cause first, then the minimal fix.
// root-cause analysis → you approve → fix → review, up to 3 rounds → PR with a "Root cause"
// section. "hotfix": true uses a hotfix/ branch and skips the approval when the bug reproduced.
//
//   juscode workflow start bugfix --key <run name> \
//     --input '{"project":"/path/to/repo","task":"...","name":"short-name","hotfix":true}'
import {
  OPUS,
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

const Rca = Schema.Struct({
  reproduced: Schema.Boolean,
  rootCause: Schema.String,
  evidence: Schema.String,
  whyMissed: Schema.String,
  alsoAffected: Schema.Array(Schema.String),
  minimalFix: Schema.String,
  criteria: Schema.Array(Schema.String),
});

workflow(
  "bugfix",
  {
    version: 3,
    payload: Schema.Struct({ ...Task.fields, hotfix: Schema.optional(Schema.Boolean) }),
    asks: { rca: "Approve root cause and fix" },
  },
  Effect.fn(function* (p) {
    const { repo, slug, branch } = names(p.hotfix ? "hotfix" : "bugfix", p);
    yield* title(
      `${p.hotfix ? "Hotfix" : "Bug fix"} (${repo}): ${p.ticket ?? p.name ?? p.task}`.slice(0, 200),
    );
    yield* inFlight(p, branch);
    const wt = yield* worktree(p.project, slug, branch);

    const rca = yield* agent("diagnose", {
      project: p.project,
      model: OPUS,
      title: `Root cause ${branch}`,
      timeout: "3 hours",
      returns: Rca,
      brief: `${context(wt, branch, p)}

Do a root-cause analysis with the debugger skill. Where these steps differ from it, the steps win:
the failing test is the one change you make.
1. Reproduce it. Write the failing test first (red) at the lowest layer that shows the bug.
2. Trace to the root cause, not the symptom: the line or rule that is wrong and why.
3. Say why tests and review missed it, and where else the same cause can bite.
4. Propose the minimal fix.
Change no product code yet; the failing test stays. Write the analysis to ${wt}/.tmp/rca.md.`,
    });
    if (!p.hotfix || !rca.value.reproduced) {
      const answer = yield* ask("approve-fix", {
        kind: "rca",
        title: `${rca.value.reproduced ? "" : "NOT REPRODUCED. "}Root cause: ${rca.value.rootCause.slice(0, 120)}. Apply the minimal fix?`,
        choices: ["Fix it", "Stop"],
        data: rca.value,
        timeout: p.hotfix ? "1 day" : "14 days",
      });
      if (Option.isNone(answer) || answer.value.choice !== "Fix it") {
        return yield* stop(`fix not approved; analysis at ${wt}/.tmp/rca.md`);
      }
    }

    const fixed = yield* agent("fix", {
      thread: rca.thread,
      timeout: "3 hours",
      brief: `Apply the minimal fix with the developer skill. The failing test must now pass; run
the checks. Add tests for the other places you listed only when the same cause breaks them
today. Do not commit. Reply with what changed.`,
    });
    const open = yield* reviewLoop(p, wt, branch, rca.value.criteria, fixed.thread, 3);
    const shipped = yield* ship(
      fixed.thread,
      open,
      `\nAdd a "Root cause" section from ${wt}/.tmp/rca.md: cause, evidence, why it was missed, what else it touched.`,
    );
    yield* afterMerge(p.project, slug, wt, shipped.value.pr, [branch]);
    return shipped.value;
  }),
);
