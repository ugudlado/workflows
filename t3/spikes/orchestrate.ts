// SPIKE, parked 2026-12-08 (not linked, not loaded: the loader ignores subfolders). It ran the
// `ask` recipe end to end; gates, send-backs, worktrees and step questions were never run. The
// owner chose the native workflows in t3/ instead; link this file by hand to pick it up again.
//
// JusCode drives a YAML recipe from this pack (config/workflows/*.yaml) through
// `orchestrator next`, so the steps are written once, in the recipe, and JusCode supplies what
// the engine lacks: a durable driver. Each engine answer becomes one JusCode primitive:
//
//   kind: exec      → a `step` that runs the step's script
//   kind: judgment  → an `agent` in a fresh thread, briefed with the step's charter
//   kind: gate      → an `ask` you answer on the Workflows page
//   needs_you       → an `ask` (the step's question, or retry / stop)
//
// The protocol is the orchestrate skill's (.agents/skills/orchestrate/SKILL.md). Run state is
// kept the way that skill says: <project>/.orchestrator/<slug>/state.yaml (written as JSON,
// which is YAML), results/ and artifacts/ beside it. Worktrees go in <project>/.tmp/worktrees.
//
//   juscode workflow start orchestrate --key <run name> --input \
//     '{"project":"/path/to/repo","workflow":"bugfix","slug":"jus-150","input":"JUS-150 ..."}'
//
// Not done yet (see README "Driving a recipe from JusCode"): `extends:` charters, tier
// escalation on retries, usage and cost in step_history, tool bindings.
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const { workflow, step, agent, ask, title, stop } = T3;

const PACK = path.join(os.homedir(), "code/workflows/config");
const ORCH = path.join(os.homedir(), ".local/bin/orchestrator");
const PATH = [
  path.join(os.homedir(), ".local/share/mise/shims"),
  path.join(os.homedir(), ".local/bin"),
  "/opt/homebrew/bin",
  process.env.PATH,
].join(":");

// The pack's tiers (config/models.yaml) on this JusCode's models.
const TIERS: Record<string, { instanceId: string; model: string }> = {
  strong: { instanceId: "claudeAgent", model: "claude-fable-5-2" },
  fable: { instanceId: "claudeAgent", model: "claude-fable-5-2" },
  code: { instanceId: "claudeAgent", model: "claude-opus-5-5" },
  opus: { instanceId: "claudeAgent", model: "claude-opus-5-5" },
  standard: { instanceId: "claudeAgent", model: "claude-sonnet-5-5" },
  sonnet: { instanceId: "claudeAgent", model: "claude-sonnet-5-5" },
  fast: { instanceId: "claudeAgent", model: "claude-haiku-5-5" },
};

type Entry = { step: string; attempt: number; status: string };
type State = {
  tokens: string[];
  step_history: Entry[];
  patch: Record<string, unknown>;
};
type Answer = {
  status: string;
  kind?: string;
  step_id?: string;
  reason?: string;
  error?: string;
  await_input?: { ask?: string; options?: string[] };
  recorded?: { status?: string; state_patch?: Record<string, unknown> };
  payload?: {
    run_path?: string;
    prompt_path?: string;
    step_dir?: string;
    env?: Record<string, string>;
    in?: Record<string, string>;
    out?: Record<string, string>;
    out_schema?: Record<string, unknown>;
    requires?: string;
    show?: string[];
    approve_as?: string;
  };
};

// Runs a program without a shell. Resolves to its exit code and stdout; only a failure to
// start rejects.
function exec(cmd: string, args: string[], opts: { cwd: string; env?: Record<string, string> }) {
  return Effect.tryPromise({
    try: () =>
      new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
        execFile(
          cmd,
          args,
          { cwd: opts.cwd, env: { ...process.env, PATH, ...opts.env }, maxBuffer: 64 << 20 },
          (error, stdout, stderr) => {
            if (error && typeof error.code !== "number") reject(error);
            else resolve({ code: error ? Number(error.code) : 0, stdout, stderr });
          },
        );
      }),
    catch: (e) => (e instanceof Error ? e : new Error(String(e))),
  });
}

// The step's charter as the worker reads it: frontmatter stripped, {in.x} / {out.x} filled
// from the payload, learnings.md appended.
function charter(a: Answer) {
  const p = a.payload ?? {};
  if (!p.prompt_path) return "";
  let text = fs.readFileSync(p.prompt_path, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
  const learnings = path.join(p.step_dir ?? "", "learnings.md");
  if (p.step_dir && fs.existsSync(learnings)) text += `\n\n${fs.readFileSync(learnings, "utf8")}`;
  return text.replace(/\{(in|out)\.([A-Za-z0-9_-]+)\}/g, (all, io, name) => p[io]?.[name] ?? all);
}

workflow(
  "orchestrate",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String, // absolute path of the repo's main checkout (a JusCode project)
      workflow: Schema.String, // a recipe in config/workflows: feature, bugfix, dev, ask, …
      slug: Schema.String, // names the run: its folder, branch and worktree
      input: Schema.String, // the ticket id or the brief, as the user would say it
    }),
    asks: { gate: "Workflow gate", question: "Step question", blocked: "Step blocked" },
  },
  Effect.fn(function* (p) {
    yield* title(`${p.workflow} (${path.basename(p.project)}): ${p.slug}`);
    const dir = path.join(p.project, ".orchestrator", p.slug);
    const stateFile = path.join(dir, "state.yaml");
    const results = path.join(dir, "results");
    const artifacts = path.join(dir, "artifacts");
    const state: State = { tokens: [], step_history: [], patch: {} };
    const cwd = () => String(state.patch.worktree_path ?? p.project);
    const attemptOf = (id: string) => 1 + state.step_history.filter((h) => h.step === id).length;

    // One engine call. Writes the state file first (scripts read it), then returns the answer
    // with the charter and the pinned model tier of a judgment step.
    const next = (name: string, after: string[]) =>
      step(
        name,
        { returns: Schema.String },
        Effect.gen(function* () {
          fs.mkdirSync(results, { recursive: true });
          fs.mkdirSync(artifacts, { recursive: true });
          fs.writeFileSync(
            stateFile,
            JSON.stringify(
              {
                change_id: p.slug,
                slug: p.slug,
                schema: p.workflow,
                repo_root: p.project,
                user_input: p.input,
                ...state.patch,
                tokens: state.tokens,
                step_history: state.step_history,
              },
              null,
              1,
            ),
          );
          const r = yield* exec(
            ORCH,
            ["next", p.workflow, "--config", PACK, "--slug", p.slug, "--artifacts-dir", artifacts, ...after],
            { cwd: cwd() },
          );
          let answer: Answer;
          try {
            answer = JSON.parse(r.stdout);
          } catch {
            return yield* Effect.fail(new Error(`orchestrator next exited ${r.code}: ${r.stderr || r.stdout}`));
          }
          let tier = "";
          if (answer.kind === "judgment") {
            const pinned = yield* exec(
              fs.readFileSync(ORCH, "utf8").split("\n")[0].slice(2), // the engine's python has PyYAML
              [
                "-c",
                "import sys,yaml;print((yaml.safe_load(open(sys.argv[1])).get('step_models') or {}).get(sys.argv[2],''))",
                path.join(PACK, "models.yaml"),
                String(answer.step_id),
              ],
              { cwd: PACK },
            );
            tier = pinned.stdout.trim();
          }
          return JSON.stringify({ answer, charter: charter(answer), tier });
        }),
      );

    // `cur` is the step being run; `direction` is what a person last said (an answer, a gate note).
    let got = JSON.parse(yield* next("next-0", [])) as { answer: Answer; charter: string; tier: string };
    let cur = got;
    let direction = "";
    for (let n = 1; n <= 300; n++) {
      const a = got.answer;
      if (a.status === "done") return { history: state.step_history, artifacts };
      if (a.status === "error") return yield* stop(`${a.step_id}: ${a.error}`);
      if (a.status === "needs_you") {
        if (a.recorded?.status && !a.await_input) {
          state.step_history.push({ step: String(a.step_id), attempt: attemptOf(String(a.step_id)), status: a.recorded.status });
        }
        const answer = yield* ask(`needs-you-${n}`, {
          kind: a.await_input ? "question" : "blocked",
          title: a.await_input
            ? `${a.step_id} asks: ${a.await_input.ask ?? "(no question text)"} (Answer in the reason box.)`
            : `${a.step_id} is blocked: ${a.reason}. Retry it?`,
          choices: a.await_input ? ["Answer", "Stop"] : ["Retry", "Stop"],
          data: a,
          timeout: "14 days",
        });
        if (Option.isNone(answer) || answer.value.choice === "Stop") {
          return yield* stop(`${a.step_id}: ${a.reason ?? "question not answered"}`);
        }
        direction = answer.value.reason ?? "";
        got = cur; // run the same step again
        continue;
      }

      cur = got;
      const id = String(a.step_id);
      const pl = a.payload ?? {};
      const attempt = attemptOf(id);
      if (pl.requires && !state.tokens.includes(pl.requires)) {
        return yield* stop(`${id} needs the "${pl.requires}" approval, which nobody gave`);
      }
      const env = {
        ...pl.env,
        ORCHESTRATOR_ATTEMPT: String(attempt),
        REPO_ROOT: p.project,
        WORKTREE_PATH: cwd(),
        STATE_YAML_PATH: stateFile,
        ORCHESTRATOR_STATE_YAML_PATH: stateFile,
        WORKTREE_BASE_DIR: path.join(p.project, ".tmp/worktrees"),
      };
      let report: string[];

      if (a.kind === "exec") {
        const out = path.join(results, `${id}-${attempt}.stdout`);
        const code = yield* step(
          `exec-${n}-${id}`,
          { returns: Schema.Number },
          Effect.map(
            exec(
              "bash",
              // config/DRIVER.md: persist-learnings takes its input as an explicit argument.
              [String(pl.run_path), ...(id === "persist-learnings" ? ["--proposed-scenarios", pl.in?.proposed_scenarios ?? ""] : [])],
              { cwd: cwd(), env },
            ),
            (r) => {
              fs.writeFileSync(out, r.stdout);
              fs.writeFileSync(out.replace(/\.stdout$/, ".stderr"), r.stderr);
              return r.code;
            },
          ),
        );
        report = ["--exit-code", String(code), "--stdout-file", out];
      } else if (a.kind === "gate") {
        const answer = yield* ask(`gate-${n}-${id}`, {
          kind: "gate",
          title: `Approve ${id} for ${p.slug}? To send it back, pick Reject and name the step in the reason. Files: ${(pl.show ?? []).join(", ")}`,
          choices: ["Approve", "Reject"],
          data: { show: pl.show ?? [] },
          timeout: "14 days",
        });
        if (Option.isNone(answer)) return yield* stop(`${id}: no answer`);
        const note = (answer.value.reason ?? "").trim();
        if (answer.value.choice === "Approve") {
          if (pl.approve_as) state.tokens.push(pl.approve_as);
          direction = note;
          report = ["--status", "completed"];
        } else {
          // A reason that is one word is taken as the step to go back to.
          report = /^[a-z0-9-]+$/.test(note)
            ? ["--status", "failed", "--out", JSON.stringify({ reset_to: note })]
            : ["--status", "failed"];
          direction = note;
        }
      } else {
        const resultFile = path.join(results, `${id}-${attempt}.json`);
        const worked = yield* agent(`run-${n}-${id}`, {
          project: p.project,
          model: TIERS[got.tier] ?? TIERS.standard,
          title: `${p.slug}: ${id}${attempt > 1 ? ` (${attempt})` : ""}`,
          timeout: "4 hours",
          returns: Schema.Struct({ out: Schema.String }),
          brief: `You run one step, "${id}" (attempt ${attempt}), of the "${p.workflow}" workflow for the change "${p.slug}".
Work in ${cwd()}; the project's main checkout is ${p.project}. Do this step only: an
orchestrator runs the others.

User direction: ${direction || p.input}
${direction ? `(The run's original input was: ${p.input})\n` : ""}
Inputs to read: ${JSON.stringify(pl.in ?? {})}
Outputs: write every one of these paths (a missing one is rejected), unless its out_schema
entry says optional: ${JSON.stringify(pl.out ?? {})}
Result keys (out_schema): ${JSON.stringify(pl.out_schema ?? {})}
Environment the step expects: ${JSON.stringify(env)}

When done, write your result as one JSON object to ${resultFile}: a value for each
out_schema key (a verdict goes here as it is, also when it rejects the work), plus "status"
and a short "summary". Then submit that same JSON, as text, in "out". Where the charter below
and these instructions disagree about protocol (status, attempts, paths), these win; the
charter wins on how to do the work.

----- CHARTER -----
${got.charter}`,
        });
        const result = JSON.parse(worked.value.out) as Record<string, unknown>;
        delete result.status;
        delete result.summary;
        report = ["--status", "completed", "--out", JSON.stringify(result)];
      }

      got = JSON.parse(
        yield* next(`next-${n}`, ["--after", id, ...report, "--attempt", String(attempt)]),
      );
      const b = got.answer;
      if (b.status === "error") continue; // nothing was recorded; stops above with the error
      if (b.status === "needs_you") continue; // recorded above when the ask is shown; a question is not an attempt
      state.step_history.push({ step: id, attempt, status: b.recorded?.status ?? "completed" });
      Object.assign(state.patch, b.recorded?.state_patch ?? {});
      if (a.kind !== "gate") direction = "";
    }
    return yield* stop("300 steps without finishing");
  }),
);
