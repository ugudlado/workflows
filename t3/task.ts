// Any task or question: picks the right workflow, says which and why, and starts it.
// pick → (you choose, when two fit about as well) → start. The work then runs as that workflow.
//
//   juscode workflow start task --key <run name> \
//     --input '{"project":"/path/to/repo","task":"your words, or the ticket'"'"'s text"}'
//
// "type" skips the picking. Picked wrong? Cancel the run it started and start again with "type".
import { OUTSIDE, READS, SONNET, Task, slugify } from "./lib/dev.ts";
import { TYPES, TYPE_NAMES, pickBrief } from "./lib/types.ts";
import type { Type } from "./lib/types.ts";

const { workflow, step, agent, ask, title, stop, start } = T3;

const TypeName = Schema.Literals(TYPE_NAMES);

// The pull request a text names: its address, else its number ("PR 41"), else a bare "#41", which
// may also be an issue.
const pullRequestIn = (text: string) =>
  /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.exec(text)?.[0] ??
  /\b(?:PR|pull request)\s*#?(\d+)\b/i.exec(text)?.[1] ??
  /#(\d+)\b/.exec(text)?.[1];

workflow(
  "task",
  {
    version: 1,
    payload: Schema.Struct({
      ...Task.fields,
      type: Schema.optional(TypeName), // skip the picking
      pr: Schema.optional(Schema.String), // for a review: the pull request's address or number
      hotfix: Schema.optional(Schema.Boolean), // urgent bug: see bugfix.ts
    }),
    asks: { type: "Which kind of work?" },
  },
  Effect.fn(function* (p, run) {
    yield* title(`Task: ${p.name ?? p.task}`.slice(0, 200));
    if (p.hotfix && p.type && p.type !== "bugfix") {
      return yield* stop(`"hotfix" is for a bugfix, not for "${p.type}"`);
    }

    let type: Type | undefined = p.hotfix ? "bugfix" : p.type;
    let why = p.hotfix ? "you asked for a hotfix" : "you chose it";
    let name = p.name;
    let ticket = p.ticket;
    let picked: Type | null = null; // what the agent picked, for the weekly review

    if (!type) {
      const { value: pick } = yield* agent("pick", {
        project: p.project,
        model: SONNET,
        title: `Pick a workflow: ${p.name ?? p.task}`.slice(0, 200),
        timeout: "15 minutes",
        ...READS,
        returns: Schema.Struct({
          type: TypeName,
          why: Schema.String,
          orElse: Schema.optional(TypeName),
          name: Schema.String,
          ticket: Schema.optional(Schema.String),
        }),
        brief: `${pickBrief(p.task)}\n\n${OUTSIDE}`,
      });
      type = picked = pick.type;
      why = pick.why;
      name ??= slugify(pick.name) || undefined;
      // The agent's word counts only for a key that stands in the text, as a whole word.
      if (!ticket && pick.ticket && /^[A-Za-z]+-\d+$/.test(pick.ticket)) {
        const whole = new RegExp(`(^|[^a-z0-9])${pick.ticket}([^a-z0-9]|$)`, "i");
        if (whole.test(p.task)) ticket = pick.ticket;
      }

      if (pick.orElse && pick.orElse !== pick.type) {
        const likely = [pick.type, pick.orElse];
        const answer = yield* ask("choose", {
          kind: "type",
          title: `Which kind of work is this? ${p.task}`.slice(0, 300),
          choices: [
            ...[...likely, ...TYPE_NAMES.filter((t) => !likely.includes(t))].map((value) => ({
              value: value as string,
              description: TYPES[value].does,
            })),
            "Stop",
          ],
          data: { picked: pick.type, why: pick.why, orElse: pick.orElse },
          timeout: "14 days",
        });
        if (Option.isNone(answer) || answer.value.choice === "Stop") {
          return yield* stop("no type was chosen; nothing was started");
        }
        if (answer.value.choice !== pick.type) why = "you chose it";
        type = answer.value.choice as Type;
      }
    }

    const pr = p.pr ?? pullRequestIn(p.task);
    if (type === "review" && !pr) {
      return yield* stop(
        'a review needs its pull request: start again with its address or number in the text, or as "pr"',
      );
    }

    // Each type gets its own fields only. "hotfix" skips an approval and "force" skips the check
    // for work in flight, so both come from your input, never from the agent.
    const work = { project: p.project, task: p.task, ...(name ? { name } : {}) };
    const change = {
      ...work,
      ...(ticket ? { ticket } : {}),
      ...(p.force === undefined ? {} : { force: p.force }),
    };
    const input = {
      "quick-fix": change,
      feature: change,
      bugfix: { ...change, ...(p.hotfix ? { hotfix: true } : {}) },
      ask: { project: p.project, task: p.task },
      research: work,
      review: { project: p.project, task: p.task, pr: pr ?? "" },
      general: work,
    }[type];

    yield* title(`Task → ${type}: ${name ?? p.task}`.slice(0, 200));
    // No version: JusCode starts the newest one. Importing the other file for its handle would
    // register that workflow twice.
    const { runId } = yield* step(
      "start",
      { returns: Schema.Struct({ runId: Schema.String }) },
      start({ name: type } as never, input as never, { key: `task/${run.id}` }),
    );
    return { type, picked, why, runId };
  }),
);
