// `task` in a real Git repository, with stand-in agents and a stand-in `gh`.
// Each command and each turn runs twice, as after a crash that lost its result; with `calm`, a command runs once.
// `/proc` is the folder `proc` of the place, which only a test of what agents leave has.
// THERMOLOOP_SRC: a checkout of Vzlentin/thermoloop, whose kit the script's `text` and `git` helpers come from.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync } from "node:fs";
import nodeTest from "node:test"; import { join } from "node:path"; import { tmpdir } from "node:os";
const here = import.meta.dirname;
if (!process.env.THERMOLOOP_SRC) throw new Error("set THERMOLOOP_SRC to a checkout of github.com/Vzlentin/thermoloop");
const lib = ["text", "git"].map((n) => readFileSync(join(process.env.THERMOLOOP_SRC, `packages/kit/lib/${n}.js`), "utf8")).join("\n");
const GH = `#!/bin/sh
echo "$@" >> "$GHDIR/calls"
case "$1 $2" in
"auth status") [ -f "$GHDIR/in" ];;
"pr list") [ ! -f "$GHDIR/pr" ] || echo "https://github.test/pr/1";;
"pr create") [ ! -f "$GHDIR/pr" ] || { echo "a pull request exists" >&2; exit 1; }; for a; do printf '%s\\n' "$a"; done > "$GHDIR/pr"; echo "https://github.test/pr/1";;
esac`;
export function place({ branch = "task/wt", origin = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "flow-"));
  const env = { ...process.env, HOME: `${root}/home`, GHDIR: root, PATH: `${root}/bin:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null" };
  const g = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  mkdirSync(`${root}/bin`); mkdirSync(`${root}/home`); writeFileSync(`${root}/bin/gh`, GH); chmodSync(`${root}/bin/gh`, 0o755); writeFileSync(`${root}/in`, "");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", `${root}/origin.git`]); execFileSync("git", ["clone", "-q", `${root}/origin.git`, `${root}/repo`], { stdio: "ignore" });
  writeFileSync(`${root}/bin/awk`, AWK, { mode: 0o755 });
  const repo = `${root}/repo`; g(repo, "config", "user.email", "t@t.test"); g(repo, "config", "user.name", "t"); g(repo, "checkout", "-q", "-B", "main");
  writeFileSync(`${repo}/package.json`, JSON.stringify({ scripts: { test: "sh t.sh" } })); writeFileSync(`${repo}/t.sh`, "! grep -q ^w a.txt"); writeFileSync(`${repo}/a.txt`, "bad\n");
  g(repo, "add", "-A"); g(repo, "commit", "-qm", "one"); g(repo, "push", "-q", "origin", "main");
  g(repo, "commit", "-q", "--allow-empty", "-m", "local only");
  g(repo, "worktree", "add", "-q", "-b", branch, `${root}/wt`, "main");
  if (!origin) g(repo, "remote", "remove", "origin");
  return { root, env, g, repo, cwd: `${root}/wt`, start: g(repo, "rev-parse", "main") };
}
/** What each step answers when a test says nothing else. */
const GOOD = {
  plan: { kind: "change", type: "feature", checks: "npm run -s test" }, "check-answer": { verdict: "pass" }, "plan-review": { verdict: "pass" },
  build: { title: "Make a good, cc @someone" }, review: { verdict: "pass" }, verify: { verdict: "pass", criteria: "2/2" },
};
const WRITES = { plan: ["plan.md"], "check-answer": ["review.md"], "plan-review": ["plan-review.md"], build: [], review: ["review.md", "notes.md"], verify: ["verify.md", "pr.md"] };
/** Prints the file `free` as the free memory. A test that writes no such file has none to read, as on a Mac. */
const AWK = `#!/bin/sh
for last; do :; done; [ "$last" != /proc/meminfo ] || { cat "$GHDIR/free" 2>/dev/null; exit; }
PATH=\${PATH#*:} exec awk "$@"`;
export const write = (p, file, text) => writeFileSync(`${p.cwd}/${file}`, text);
let writes = 0;
/** A good turn of `step`: its texts, the work, and its answer with `given` over it. */
export function act(p, step, given = {}) {
  const n = ++writes; const { nothing, texts = {}, ...rest } = given;
  if (step === "build" && !nothing) write(p, "a.txt", `good ${n}\n`);
  return `Bash {"cmd": "ls {}"}\nDone.\n${WRITES[step].filter((file) => texts[file] !== null).map((file) => `<file name="${file}">\n${texts[file] ?? `${file} ${n} for @someone, see {x}`}\n</file>\n`).join("")}\`\`\`json\n${JSON.stringify({ status: "completed", ...GOOD[step], summary: `${step} ${n} done`, ...rest })}\n\`\`\``;
}
/** `agents[step]`: one entry per turn of the step, each an object for the answer or (p, prompt, step) => reply; the last one repeats. */
export async function go(p, { agents = {}, answers = [], args = {}, config = {} } = {}) {
  const said = { prompts: [], questions: [], steps: [], next: [], cmds: [], models: {}, on: {}, log: [], chats: new Set() }; const turn = {};
  const once = (cmd) => { const a = (typeof cmd === "string" ? ["sh", "-c", cmd] : cmd).map((part) => part.replace("cd /proc ", `cd ${p.root}/proc `)); return spawnSync(a[0], a.slice(1), { cwd: p.cwd, env: p.env, encoding: "utf8" }); };
  const twice = (cmd) => { said.cmds.push([cmd].flat().join(" ")); if (!p.calm) once(cmd); return once(cmd); };
  const sh = async (cmd, o) => { const r = p.broken?.test([cmd].flat().join(" ")) ? { status: 1, stdout: "", stderr: "gone" } : twice(cmd); if (r.status !== 0) { const m = `${cmd} failed: ${r.stdout}${r.stderr}`; if (o?.settle) return { error: m }; throw new Error(m); } return r.stdout.replace(/\n$/, ""); };
  const G = { args: { task: "Make a.txt good\nmore", start: p.start, ...args }, config, runId: "r1", cwd: p.cwd, sh, ok: async (c) => twice(c).status === 0, phase: (t, next) => (next === undefined ? said.steps.push(t) : said.next.push([t, ...next])), log: (line) => said.log.push(line), title() {}, sleep: async (ms) => p.sleep(ms), parallel: (thunks) => Promise.all(thunks.map((thunk) => thunk())),
    input: async (q) => { said.questions.push(q); if (answers.length === 0) throw new Error(`no answer for: ${q.slice(0, 600)}`); const a = answers.shift(); return typeof a === "function" ? a(q) : a; },
    session: ({ as, provider, model }, chat = {}) => ({ ask: async (prompt, { settle } = {}) => {
      said.models[as] = model; said.on[as] = `${provider}/${model}`; said.prompts.push([as, prompt]); said.chats.add(chat); const list = agents[as] ?? [{}]; const n = (turn[as] = (turn[as] ?? 0) + 1); const f = list[Math.min(n, list.length) - 1];
      if (/^Your step is not complete/.test(prompt) && typeof f !== "function") throw new Error(`${as}: ${prompt}`);
      const one = () => (typeof f === "function" ? f(p, prompt, as) : act(p, as, f)); try { await one(); return await one(); } catch (error) { if (settle && error.message.startsWith("away")) return { error: error.message }; throw error; } } }) };
  const source = readFileSync(join(here, "dist/task.js"), "utf8").replace("export const meta", "const meta");
  const F = Object.getPrototypeOf(async () => {}).constructor;
  return { result: await new F(...Object.keys(G), `${lib}\n${source}`)(...Object.values(G)), said };
}
export const pr = (p) => (existsSync(`${p.root}/pr`) ? readFileSync(`${p.root}/pr`, "utf8") : undefined);
export const remote = (p) => p.g(p.repo, "ls-remote", "--heads", "origin").split("\n").map((l) => l.split("/").slice(2).join("/"));
export const promptsOf = (said, step) => said.prompts.filter(([as]) => as === step).map(([, prompt]) => prompt);
/** `test` of Node; with PART=1/3 only each third one, so that parts can run side by side. */
let count = 0; const [part, parts] = (process.env.PART ?? "0/1").split("/").map(Number);
export const test = (name, f) => { if (count++ % parts === part) nodeTest(name, f); };
