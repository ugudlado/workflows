// Ask: one question, one answer with its sources. Changes nothing.
// look → (one question back, when yours is unclear) → answer.
//
//   juscode workflow start ask --key <run name> \
//     --input '{"project":"/path/to/repo","task":"your question"}'
import { OUTSIDE, READS, SONNET, skill } from "./lib/dev.ts";

const { workflow, agent, ask, title, stop } = T3;

const Answer = Schema.Struct({
  unclear: Schema.optional(Schema.String), // the one question to ask back; then the rest is empty
  answer: Schema.String,
  sources: Schema.Array(Schema.String),
  notKnown: Schema.Array(Schema.String),
});

workflow(
  "ask",
  {
    version: 1,
    payload: Schema.Struct({ project: Schema.String, task: Schema.String }),
    asks: { clarify: "Question back" },
  },
  Effect.fn(function* (p) {
    yield* title(`Ask: ${p.task}`.slice(0, 200));
    const explorer = yield* skill("explorer", p.project);
    let found = yield* agent("answer", {
      project: p.project,
      model: SONNET,
      title: `Answer: ${p.task}`.slice(0, 200),
      timeout: "1 hour",
      returns: Answer,
      ...READS,
      brief: `Answer this question. Change nothing.

Question:
${p.task}

How:
- Look in this project first: search it for the question's terms and read what matches. What the
  project says outranks the web; when they disagree, say so and cite both.
- Use the web for what the project doesn't cover, unless its instructions keep you to the project.
  Open each page you cite: a search result's snippet is not a source. Prefer official pages and
  check the date.
- Every claim has a source you opened now. What the sources don't settle goes under notKnown. Never
  guess, and never cite something you didn't open.
- For how something in this project works, look the way the explorer skill below does: its bar, not
  its pipeline or result format.
${OUTSIDE}

${explorer}

Submit:
- answer: Markdown. The answer itself first, in at most five sentences, without repeating the
  question; then only the detail needed to act on it, with source numbers like [1]. When the sources
  don't answer it, say that you don't know, why, and what would settle it.
- sources: in the order of the numbers. A file as path:line, a page as title and address.
- notKnown: what stays open.
- unclear: leave it out, unless the question can mean two different things and the project doesn't
  decide which. Then it is one short question back, and the other fields stay empty.`,
    });
    if (found.value.unclear) {
      const reply = yield* ask("clarify", {
        kind: "clarify",
        title: found.value.unclear.slice(0, 300),
        choices: [
          { value: "Answer", description: "Write your answer as the reason", requireReason: true },
          "Stop",
        ],
        data: { question: p.task },
        timeout: "14 days",
      });
      if (Option.isNone(reply) || reply.value.choice === "Stop") {
        return yield* stop("the question back was not answered");
      }
      found = yield* agent("answer-2", {
        thread: found.thread,
        timeout: "1 hour",
        returns: Answer,
        brief: `The person says: ${reply.value.reason ?? ""}

Now answer, by the same rules. Don't ask again: if something is still open, take the likeliest
meaning and say in the answer which one you took.`,
      });
    }
    const { answer, sources, notKnown } = found.value;
    return { answer, sources, notKnown };
  }),
);
