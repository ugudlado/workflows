// General: any task the other workflows are not for. Nothing is done before you have seen the plan.
// plan → you approve, revise or stop → a fresh agent does the plan, and only the plan → a second
// agent checks the result, up to 2 rounds.
//
//   juscode workflow start general --key <run name> \
//     --input '{"project":"/path/to/folder","task":"what to do","name":"short-name"}'
import { OPUS, OUTSIDE, READS, checkLoop } from "./lib/dev.ts";

const { workflow, agent, ask, title, stop } = T3;

const Plan = Schema.Struct({
  understanding: Schema.String,
  steps: Schema.Array(Schema.String),
  changes: Schema.Array(Schema.String),
  doneWhen: Schema.Array(Schema.String),
});
const Done = Schema.Struct({
  summary: Schema.String,
  results: Schema.Array(Schema.String),
  notDone: Schema.Array(Schema.String),
});

const REPOSITORY = `A repository's AGENTS.md says how to change it. If it doesn't, and the task doesn't say to write in
place: a new branch in a worktree under its .tmp/worktrees/, ending in a pull request. A folder without
a remote is written in place, with no commit. Never merge a pull request.`;

const bullets = (items: ReadonlyArray<string>) =>
  items.length ? items.map((item) => `- ${item}`).join("\n") : "- none";
const written = (plan: typeof Plan.Type) => `${plan.understanding}

Steps:
${bullets(plan.steps)}

What it changes:
${bullets(plan.changes)}

Done when:
${bullets(plan.doneWhen)}`;

workflow(
  "general",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      task: Schema.String,
      name: Schema.optional(Schema.String),
    }),
    asks: { plan: "Approve plan" },
  },
  Effect.fn(function* (p) {
    const name = p.name ?? p.task;
    yield* title(`General: ${name}`.slice(0, 200));

    let plan = yield* agent("plan", {
      project: p.project,
      model: OPUS,
      title: `Plan: ${name}`.slice(0, 200),
      timeout: "2 hours",
      returns: Plan,
      ...READS,
      brief: `Plan this task. Do none of it yet: the owner reads the plan first, and another agent then does
exactly what the plan says and nothing else.

Task:
${p.task}

Look at what is there now, so the plan names real files, tickets, pages and commands. Submit:
- understanding: what you take the task to be, and anything you assumed, in at most four sentences.
- steps: what will be done, in order. Enough for someone who sees only the plan. When a skill that
  you have here fits a step, name it in the step (for code: developer, then code-reviewer).
- changes: every single thing that will be different afterwards, one line each: files, tickets,
  messages, settings, anything sent, bought, published or deleted, on this machine or elsewhere. Say
  for each one if it can't be undone. Leave no change out: what isn't listed won't be done. Don't list
  what stays as it is.
- doneWhen: how to tell that it worked, each one checkable.
${REPOSITORY}
If the whole task is one change to one repository's code, say in
understanding that the "feature" or "quick-fix" workflow fits better. Never plan to read, print or copy a password or key.
${OUTSIDE}`,
    });
    // Always asked, also when the plan says it changes nothing: that is the planner's own word.
    for (let i = 1; ; i++) {
      const answer = yield* ask(`approve-plan-${i}`, {
        kind: "plan",
        title: `Do this? ${plan.value.changes.length} change${plan.value.changes.length === 1 ? "" : "s"}: ${name}`.slice(0, 300),
        choices: ["Do it", { value: "Revise", requireReason: true }, "Stop"],
        data: plan.value,
        timeout: "14 days",
      });
      if (Option.isNone(answer) || answer.value.choice === "Stop") {
        return yield* stop("plan not approved; nothing was changed");
      }
      if (answer.value.choice === "Do it") break;
      if (i === 3) return yield* stop("plan revised twice already; nothing was changed");
      plan = yield* agent(`plan-${i + 1}`, {
        thread: plan.thread,
        timeout: "2 hours",
        returns: Plan,
        brief: `The owner wants the plan revised: ${answer.value.reason ?? "(no reason given)"}\nSubmit the whole plan again. Still do none of it.`,
      });
    }

    const approved = written(plan.value);
    let done = yield* agent("do", {
      project: p.project,
      model: OPUS,
      title: `Do: ${name}`.slice(0, 200),
      timeout: "4 hours",
      returns: Done,
      brief: `Do this plan. The owner approved exactly this text, so do all of it and nothing that isn't in it.
When something turns out different from the plan, or needs a change the plan doesn't list, leave that
part and report it in notDone. Load the skills the plan names.

The task was:
${p.task}

The approved plan:
${approved}

${REPOSITORY}
Never print or copy a password
or key.
${OUTSIDE}

Submit summary (what you did, at most five sentences), results (each thing made or changed, with its
path or address) and notDone (each thing left, and why).`,
    });

    const open = yield* checkLoop(
      p.project,
      `Check: ${name}`,
      () => `Check whether this approved plan was done, all of it and nothing else.

The plan:
${approved}

What the agent says it did:
${done.value.summary}
Results:
${bullets(done.value.results)}
Not done:
${bullets(done.value.notDone)}

Look at the results themselves, not at what is said about them: open every file, page and pull request
named, and in a repository read \`git status\` and \`git diff\` for changes nobody mentioned. Go through "Done when" one by one. A change the plan doesn't list is a finding.`,
      Effect.fn(function* (findings, round) {
        done = yield* agent(`fix-${round}`, {
          thread: done.thread,
          timeout: "2 hours",
          returns: Done,
          brief: `A second agent checked the result and found:
- ${findings.join("\n- ")}

Fix each one within the approved plan. What the plan doesn't cover stays undone: report it in notDone.
Submit summary, results and notDone again, for the whole task.`,
        });
      }),
      2,
    );
    return { ...done.value, open };
  }),
);
