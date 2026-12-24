// Research: a question that needs many sources, answered with a report. Changes nothing but its
// own report file, <project>/.tmp/workflows/<name>-<run>/report.md. If the repo doesn't ignore
// .tmp/ yet, it is added to .git/info/exclude.
// research → a second agent opens the sources and checks every finding, up to 2 rounds → report.
//
//   juscode workflow start research --key <run name> \
//     --input '{"project":"/path/to/repo","task":"what to find out","name":"short-name"}'
import { OPUS, OUTSIDE, READS, checkLoop, save, slugify } from "./lib/dev.ts";

const { workflow, agent, title } = T3;

const Report = Schema.Struct({ summary: Schema.String, report: Schema.String });

workflow(
  "research",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      task: Schema.String,
      name: Schema.optional(Schema.String),
    }),
  },
  Effect.fn(function* (p, run) {
    const name = p.name ?? p.task;
    const folder = `${slugify(name) || "research"}-${run.id.slice(0, 8)}`;
    yield* title(`Research: ${name}`.slice(0, 200));

    let found = yield* agent("research", {
      project: p.project,
      model: OPUS,
      title: `Research: ${name}`.slice(0, 200),
      timeout: "4 hours",
      returns: Report,
      ...READS,
      brief: `Research this and write a report. Change nothing: you submit the report, and the workflow
saves it.

What to find out:
${p.task}

How:
- Say first which questions the report must answer, then look for each one's answer: this project's
  own files when they bear on it, then the web. Prefer primary and official sources, and check dates.
- Open every source you cite: a search result's snippet is not a source. Look for what speaks against
  your conclusion too.
- Every finding names its source. Keep apart what a source says, what you conclude, and what nobody
  could tell you. Never guess a number.
- If this project has skills or rules of its own for research or fact-checking, follow them as far as
  they fit here: you write no files and ask nobody.
${OUTSIDE}

The report is Markdown for a busy reader: the answer or recommendation first, then the findings with
source numbers like [1], what speaks against it, what is not known, and the numbered sources (title,
address, date). Submit it as report, and summary: the conclusion in at most five sentences.`,
    });
    let file = yield* save("save-1", p.project, folder, found.value.report);

    const open = yield* checkLoop(
      p.project,
      `Check research: ${name}`,
      () => `Check the research report ${file}. It should answer:
${p.task}

Open its sources and compare: a finding whose source doesn't say it, can't be opened or is out of
date is a finding of yours. So is a conclusion the findings don't carry, an important question left
out, and a guess written as a fact.`,
      Effect.fn(function* (findings, round) {
        found = yield* agent(`revise-${round}`, {
          thread: found.thread,
          timeout: "2 hours",
          returns: Report,
          brief: `A second reader checked the report against its sources and found:
- ${findings.join("\n- ")}

Fix each one, or say in the report why it stands. Submit the whole report and summary again.`,
        });
        file = yield* save(`save-${round + 1}`, p.project, folder, found.value.report);
      }),
      2,
    );
    return { summary: found.value.summary, report: file, open };
  }),
);
