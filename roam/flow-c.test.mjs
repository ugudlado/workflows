// The code review and the goal check, at the same time.
import { test } from "./flow.harness.mjs"; import assert from "node:assert/strict"; import { existsSync, mkdirSync, writeFileSync } from "node:fs"; import { spawn } from "node:child_process";
import { place, go, pr, remote, promptsOf, act, write } from "./flow.harness.mjs";
const is = (r, status, words = /./) => { assert.equal(r.result.status, status, JSON.stringify(r.result)); assert.match(r.result.report.join("\n"), words); };
const none = () => assert.fail("no agent may run"); const quick = { plan: [{ kind: "quick" }] };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (f) => { for (let n = 0; n < 200; n++) { if (f()) return; await wait(10); } assert.fail("waited in vain for the other agent"); };
const away = () => { throw new Error("away: the model is overloaded"); };
const again = (r, step) => promptsOf(r.said, step).length;
test("both start before either has answered, and the pull request has the text of both", async () => {
  const p = place(); const here = new Set(); const meet = async (q, x, step) => { here.add(step); await until(() => here.size === 2); return act(q, step); };
  const r = await go(p, { agents: { ...quick, review: [meet], verify: [meet] } }); is(r, "done", /review \d+ done[\s\S]*verify \d+ done[\s\S]*Goal check: 2\/2/);
  assert.deepEqual(r.said.steps.slice(-2), ["review", "ship"]); assert.match(pr(p), /pr\.md \d+[\s\S]*notes\.md \d+/); assert.doesNotMatch(pr(p), /(verify|review)\.md/);
  assert.match(promptsOf(r.said, "review")[0], /# The `code-reviewer` skill/); assert.match(promptsOf(r.said, "verify")[0], /# The `qa-tester` skill/); assert.match(promptsOf(r.said, "verify")[0], /ran `npm run -s test` on this commit/);
});
test("one has already found something: the other one is waited for, the builder gets both in one round, and both check the fix", async () => {
  const p = place(); let ended = false;
  const verify = [async (q, x, step) => { await wait(60); ended = true; return act(q, step, { verdict: "needs_work", summary: "criterion 2 fails", texts: { "verify.md": "got 1, not 2" } }); }, {}];
  const build = [{}, (q, x, step) => { assert.ok(ended); return act(q, step); }];
  const r = await go(p, { agents: { ...quick, build, review: [{ verdict: "needs_work", summary: "a leak", texts: { "review.md": "a.js:3 leaks" } }, {}], verify } }); is(r, "done");
  assert.equal(again(r, "build"), 2); assert.match(promptsOf(r.said, "build")[1], /review: a leak\s+a\.js:3 leaks\s+verify: criterion 2 fails\s+got 1, not 2/);
  for (const step of ["review", "verify"]) { assert.equal(again(r, step), 2); assert.match(promptsOf(r.said, step)[1], /a\.js:3 leaks[\s\S]*got 1, not 2/); }
});
for (const [bad, good] of [["review", "verify"], ["verify", "review"]])
  test(`one pass is not enough: ${bad} finds something, ${good} passes`, async () => {
    const p = place(); const r = await go(p, { agents: { ...quick, [bad]: [{ verdict: "needs_work", summary: "no good" }], build: [{}, () => { assert.equal(pr(p), undefined); return act(p, "build"); }] }, answers: ["stop"] });
    is(r, "stopped"); assert.match(r.said.questions[0], new RegExp(`^review needs you: ${bad}: no good`)); assert.doesNotMatch(r.said.questions[0], new RegExp(`${good}: `)); assert.equal(again(r, good), 4); assert.deepEqual(remote(p), ["main"]);
  });
test("a change that is more than quick is planned anew, with what the goal check found", async () => {
  const r = await go(place(), { agents: { plan: [{ kind: "quick" }, { kind: "change" }], review: [{ verdict: "replan", summary: "it also renames" }], verify: [{ verdict: "needs_work", summary: "criterion 1 fails" }] }, answers: ["stop"] });
  is(r, "stopped"); assert.equal(again(r, "build"), 1); assert.match(promptsOf(r.said, "plan")[1], /it also renames[\s\S]*criterion 1 fails/);
});
test("one that fails goes to the person after the other has ended, and both run again; `verify` is no step to name", async () => {
  const p = place(); let ended = false; const review = [async (q, x, step) => { await wait(60); ended = true; return act(q, step); }, {}];
  const r = await go(p, { agents: { ...quick, review, verify: [away, {}] }, answers: [(q) => { assert.ok(ended); assert.equal(pr(p), undefined); assert.match(q, /^review needs you: verify failed: away/); assert.doesNotMatch(q, /\([^)]*verify/); return "again"; }] });
  is(r, "done"); assert.equal(again(r, "review"), 2); assert.equal(again(r, "build"), 1);
  // Its chat may not have begun: it gets its whole brief again, the other one goes on in its own.
  assert.match(promptsOf(r.said, "verify")[1], /# The goal check[\s\S]*<document name="plan\.md">[\s\S]*Never push[\s\S]*verify failed: away/); assert.match(promptsOf(r.said, "review")[1], /^Your step runs again in this chat/);
});
test("one fails while the other changes a file: both run again, the one that failed with its whole brief", async () => {
  const r = await go(place(), { agents: { ...quick, review: [(q, x, step) => { write(q, "a.txt", "good for me\n"); return act(q, step); }, {}], verify: [away, {}] } });
  is(r, "done"); assert.equal(r.said.questions.length, 0); assert.match(promptsOf(r.said, "verify")[1], /# The goal check[\s\S]*directory was changed/);
});
test("a pass of the goal check needs every criterion and its text, whatever it asks", async () => {
  const p = place(); const odd = { criteria: "await_input", ask: "Is 3 of 4 enough?", texts: { "pr.md": null } };
  const r = await go(p, { agents: { ...quick, verify: [odd, (q, x, step) => { assert.match(x, /not complete[\s\S]*pr\.md is missing[\s\S]*a pass needs all/); return act(q, step); }] } }); is(r, "done", /Goal check: 2\/2/); assert.match(pr(p), /pr\.md \d+/); assert.equal(r.said.questions.length, 0);
});
test("what one found goes to the builder also when the other one failed or did not end as it must", async () => {
  for (const verify of [[away, {}], [() => "none }", () => "none }", {}]]) {
    const r = await go(place(), { agents: { ...quick, review: [{ verdict: "needs_work", summary: "a leak" }, {}], verify } }); is(r, "done"); assert.equal(r.said.questions.length, 0); assert.match(promptsOf(r.said, "build")[1], /a leak/); assert.ok(r.said.log.some((line) => /^verify (failed|did not end)/.test(line)));
  }
});
test("both wait for free memory together: one look, one line, and neither starts before", async () => {
  const p = place(); let slept = 0; const memory = (mb) => writeFileSync(`${p.root}/free`, `${mb}\n`); p.sleep = () => { if (++slept === 2) memory(2100); };
  const starts = (q, x, step) => { assert.equal(slept, 2); return act(q, step); };
  const r = await go(p, { agents: { ...quick, build: [(q, x, step) => { const y = act(q, step); memory(900); return y; }], review: [starts], verify: [starts] } }); is(r, "done");
  assert.deepEqual(r.said.log.filter((line) => /waits/.test(line)), ["review waits: the agents' machine has 900 MB of free memory, and review starts with 2100"]);
  assert.equal(r.said.cmds.filter((cmd) => /MemAvailable/.test(cmd)).length, 5);
  // What the page's list knows the wait by, and that it has ended.
  assert.deepEqual(r.said.next, [["review", "free memory", "ship"], ["review", "ship"]]);
});
test("nothing is cleaned while the other one still works, and a file that Git does not know is no change", async () => {
  const p = place(); let made = false;
  const review = [(q, x, step) => { write(q, "mine.txt", "x"); made = true; return act(q, step); }]; const verify = [async (q, x, step) => { await until(() => made); await wait(60); assert.ok(existsSync(`${q.cwd}/mine.txt`)); return act(q, step); }];
  const r = await go(p, { agents: { ...quick, review, verify } }); is(r, "done"); assert.equal(again(r, "review"), 1); assert.equal(existsSync(`${p.cwd}/mine.txt`), false);
});
test("a file changed without a commit: no verdict counts, and in the end a person is asked", async () => {
  const p = place(); const r = await go(p, { agents: { ...quick, verify: [(q, x, step) => { write(q, "a.txt", "good for me\n"); return act(q, step); }] }, answers: ["stop"] });
  is(r, "stopped"); assert.match(r.said.questions[0], /nothing that they found counts/); assert.equal(again(r, "review"), 4); assert.equal(again(r, "build"), 1); assert.deepEqual(remote(p), ["main"]); assert.equal(pr(p), undefined);
});
/** A program that really runs, and what Linux would say of it. */
function runs(p, { env, parent = 1, tty = 0, name = "node", deaf = false }) {
  const child = spawn("sh", ["-c", `${deaf ? 'trap "" TERM; ' : ""}while :; do sleep 0.1; done`], { stdio: "ignore" }); const dir = `${p.root}/proc/${child.pid}`; mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/environ`, env.join("\0")); writeFileSync(`${dir}/comm`, `${name}\n`); writeFileSync(`${dir}/stat`, `${child.pid} (a) (b c) S ${parent} 7 7 ${tty} -1\n`);
  return { child, gone: () => child.signalCode };
}
/** A place whose worktree has this name. */
function named(name) { const p = place(); p.g(p.repo, "worktree", "move", p.cwd, `${p.root}/${name}`); p.cwd = `${p.root}/${name}`; return p; }
test("what an agent left running is stopped, also one that does not listen, and nothing else is", async () => {
  const p = named("make-a-txt-good-0a1b2c3d"); p.calm = true; const all = {}; const here = [`OLDPWD=${p.cwd}`, "PWD=/tmp/x"]; let early;
  const leave = (q, x, step) => { all.server = runs(p, { env: here }); all.deaf = runs(p, { env: here, name: "vite", deaf: true });
    mkdirSync(`${p.root}/proc/77`); writeFileSync(`${p.root}/proc/77/comm`, "systemd\n"); all.user = runs(p, { env: here, parent: 77, name: "java" });
    all.owned = runs(p, { env: here, parent: 78 }); all.person = runs(p, { env: here, tty: 34816 }); all.other = runs(p, { env: ["PWD=/srv/app"] }); early = Object.values(all).map(({ gone }) => gone()); return act(q, step); };
  try {
    const r = await go(p, { agents: { ...quick, verify: [(q, x, step) => (all.server ? act(q, step) : leave(q, x, step))] } }); is(r, "done"); await wait(100);
    assert.deepEqual(early, [null, null, null, null, null, null]);
    assert.deepEqual(Object.entries(all).map(([name, { gone }]) => [name, gone()]), [["server", "SIGTERM"], ["deaf", "SIGKILL"], ["user", "SIGTERM"], ["owned", null], ["person", null], ["other", null]]);
    const said = r.said.log.filter((line) => / left /.test(line)); assert.equal(said.length, 1); assert.match(said[0], /^review and verify left 3 running, now stopped: (?=.*node)(?=.*vite)(?=.*java)/);
  } finally { for (const { child } of Object.values(all)) child.kill("SIGKILL"); }
});
test("what it left is stopped also when the agent fails, and a run's worktree counts by its name alone", async () => {
  const p = named("make-a-txt-good-0a1b2c3d"); let left; const plan = [(q) => { left ??= runs(p, { env: ["NOTES=/tmp/-w-make-a-txt-good-0a1b2c3d/1"] }); return away(); }];
  try { await assert.rejects(go(p, { agents: { plan } }), /away/); await wait(100); assert.equal(left.gone(), "SIGTERM"); } finally { left?.child.kill("SIGKILL"); }
});
test("a run with a name of its own stops nothing: another run's folder may begin with it", async () => {
  const p = named("fix"); let other; const plan = [(q, x, step) => { other ??= runs(p, { env: [`PWD=${p.root}/fix-2`] }); return act(q, step, { kind: "quick" }); }];
  try { is(await go(p, { agents: { plan } }), "done"); await wait(100); assert.equal(other.gone(), null); } finally { other?.child.kill("SIGKILL"); }
});
test("a look for leftovers that fails costs no step", async () => {
  const p = named("make-a-txt-good-0a1b2c3d"); p.broken = /cd \/proc /;
  const r = await go(p, { agents: quick }); is(r, "done"); assert.match(r.said.log.join("\n"), /could not look for what review and verify left running: .*gone/);
});
