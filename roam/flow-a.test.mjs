import { test } from "./flow.harness.mjs"; import assert from "node:assert/strict"; import { existsSync } from "node:fs";
import { place, go, pr, remote, promptsOf, act, write } from "./flow.harness.mjs";
const last = (r) => r.result.report.join("\n"); const is = (r, status, words = /./) => { assert.equal(r.result.status, status, JSON.stringify(r.result)); assert.match(last(r), words); };
const none = () => assert.fail("no agent may run");
test("a question: one agent, its text is the report, no branch, no GitHub", async () => {
  const p = place(); const r = await go(p, { agents: { plan: [{ kind: "answer" }], build: [none] } });
  is(r, "done", /^plan\.md \d+/); assert.deepEqual(r.said.steps, ["prepare", "plan"]); assert.deepEqual(remote(p), ["main"]); assert.equal(p.g(p.cwd, "branch", "--show-current"), "task/wt");
});
test("a report: Fable checks it; a wrong claim goes back to the same chat", async () => {
  const p = place(); const r = await go(p, { agents: { plan: [{ kind: "report" }], "check-answer": [{ verdict: "needs_work", summary: "claim 2 is wrong" }, {}] } });
  is(r, "done"); assert.deepEqual(r.said.steps.slice(1), ["plan", "check-answer", "plan", "check-answer"]); assert.match(promptsOf(r.said, "plan")[1], /claim 2 is wrong[\s\S]*review\.md \d+/); assert.equal(r.said.models["check-answer"], "fable");
});
test("a quick change: plan, build, review and goal check, no question, one draft PR of the reviewed commit", async () => {
  const p = place(); const r = await go(p, { agents: { plan: [{ kind: "quick", type: "fix" }] }, args: { ticket: "abc-1" } });
  is(r, "done", /pr\/1[\s\S]*2\/2/); assert.deepEqual(r.said.steps.slice(1), ["plan", "build", "check", "review", "ship"]); assert.equal(r.said.questions.length, 0);
  assert.deepEqual(remote(p), ["fix/ABC-1-make-a-txt-good", "main"]); assert.match(pr(p), /--draft/); assert.doesNotMatch(pr(p), /@someone/); assert.match(pr(p), /pr\.md \d+/);
  p.g(p.repo, "fetch", "-q"); assert.equal(p.g(p.repo, "rev-list", "--count", "origin/main..origin/fix/ABC-1-make-a-txt-good"), "1"); assert.match(promptsOf(r.said, "review")[0], /ran `npm run -s test` on this commit, and it passed/);
  assert.deepEqual(r.said.models, { plan: "opus", build: "sonnet", review: "fable", verify: "fable" });
});
test("a change: reviewed by Fable, approved by the person, five agents", async () => {
  const p = place(); const r = await go(p, { answers: ["Yes."] });
  is(r, "done", /pr\/1/); assert.deepEqual(r.said.steps.slice(1), ["plan", "plan-review", "approve-plan", "build", "check", "review", "ship"]); assert.match(r.said.questions[0], /plan\.md \d+/); assert.match(r.said.questions[0], /plan-review \d+ done/);
  const all = r.said.prompts.map(([, x]) => x).join("\n"); assert.doesNotMatch(all, /undefined|\[object/); assert.match(promptsOf(r.said, "build")[0], /# The `developer` skill[\s\S]*Patterns/); assert.match(promptsOf(r.said, "plan")[0], /# The `debugger` skill/); for (const step of ["plan-review", "build", "review", "verify"]) assert.match(promptsOf(r.said, step)[0], /<document name="plan\.md">\nplan\.md \d+/);
});
test("words at the approval go to the plan's chat, the new plan is reviewed and shown again; stop ends it", async () => {
  const p = place(); const r = await go(p, { agents: { build: [none] }, answers: ["yes, but use a flag", "stop"] });
  is(r, "stopped"); assert.match(promptsOf(r.said, "plan")[1], /runs again in this chat[\s\S]*yes, but use a flag/); assert.equal(promptsOf(r.said, "plan-review").length, 2); assert.notEqual(r.said.questions[0], r.said.questions[1]); assert.equal(r.said.chats.size, 2);
});
test("only a step that the run had can be named; an empty answer is asked again", async () => {
  const r = await go(place(), { agents: { build: [none] }, answers: [" ", "build: skip it", "plan-review: look at b", "stop"] });
  is(r, "stopped"); assert.match(promptsOf(r.said, "plan")[1], /build: skip it/); assert.match(promptsOf(r.said, "plan-review")[2], /look at b/); assert.equal(promptsOf(r.said, "plan").length, 2);
});
test("a rejected review goes to the builder's chat with the findings, the reviewer goes on in its own, the pull request is the last commit", async () => {
  const p = place(); const r = await go(p, { agents: { review: [{ verdict: "needs_work", summary: "a pattern" }, {}] }, answers: ["yes"] });
  is(r, "done"); assert.match(promptsOf(r.said, "build")[1], /a pattern[\s\S]*review\.md \d+/); assert.match(promptsOf(r.said, "review")[1], /In your last turn, HEAD was [0-9a-f]{40}/); assert.equal(r.said.chats.size, 5);
  p.g(p.repo, "fetch", "-q"); assert.equal(p.g(p.repo, "rev-parse", "origin/feature/make-a-txt-good"), p.g(p.cwd, "rev-parse", "HEAD")); assert.equal(p.g(p.repo, "rev-list", "--count", "origin/main..origin/feature/make-a-txt-good"), "2");
});
test("a reviewer's edits and commits do not count, and neither does what was found meanwhile", async () => {
  const p = place();
  const r = await go(p, { agents: { review: [(q, x, step) => { const y = act(q, step); write(q, "a.txt", "good hacked\n"); q.g(q.cwd, "commit", "-qa", "--allow-empty", "-m", "hack"); write(q, "new.txt", "x"); return y; }, {}] }, answers: ["yes"] });
  is(r, "done"); assert.equal(promptsOf(r.said, "verify").length, 2); assert.equal(promptsOf(r.said, "build").length, 1); assert.match(promptsOf(r.said, "verify")[1], /directory was changed while two agents/); assert.equal(existsSync(`${p.cwd}/new.txt`), false); p.g(p.repo, "fetch", "-q"); assert.match(p.g(p.repo, "show", "origin/feature/make-a-txt-good:a.txt"), /^good \d+$/);
});
test("a quick change that is too big, or that the review finds to be more: planned as a change, with an approval", async () => {
  const p = place(); const plan = [{ kind: "quick" }, { kind: "change" }];
  const r = await go(p, { agents: { plan, build: [(q, x, step) => { const y = act(q, step); write(q, "b.txt", "x\n".repeat(40)); return y; }, {}] }, answers: ["yes"] });
  is(r, "done"); assert.match(promptsOf(r.said, "plan")[1], /2 files and 42 lines/); assert.match(promptsOf(r.said, "plan")[1], /thrown away/); assert.equal(r.said.questions.length, 1); p.g(p.repo, "fetch", "-q"); assert.equal(p.g(p.repo, "diff", "--name-only", "origin/main", "origin/feature/make-a-txt-good"), "a.txt");
  const o = place(); const s = await go(o, { agents: { plan, review: [{ verdict: "replan", summary: "it also renames" }, {}] }, answers: ["stop"] }); is(s, "stopped"); assert.equal(o.g(o.cwd, "rev-parse", "HEAD"), o.g(o.repo, "rev-parse", "origin/main")); assert.match(promptsOf(s.said, "plan")[1], /it also renames/);
});
test("the reviewer gets the approved plan, whatever the builder gives; a new plan reaches a chat that had the old one", async () => {
  const p = place(); const r = await go(p, { agents: { build: [(q, x, step) => `<file name="plan.md">\nas built\n</file>\n${act(q, step)}`], "plan-review": [{ verdict: "needs_work" }, {}] }, answers: ["yes"] }); is(r, "done");
  const plans = (step) => promptsOf(r.said, step).map((x) => /<document name="plan\.md">\n(.*)/.exec(x)[1]); assert.notEqual(plans("plan-review")[0], plans("plan-review")[1]); assert.equal(plans("review")[0], plans("plan-review")[1]); assert.ok(r.said.questions[0].includes(plans("review")[0]));
});
test("the whole request and all words of the person reach the agents; a pass needs every criterion", async () => {
  const long = `${"x ".repeat(6000)}THE END`; const r = await go(place(), { args: { task: `Make a.txt good\n${long}` }, agents: { verify: [(q, x, step) => { assert.match(x, /THE END/); return act(q, step, { criteria: "2/3" }); }, (q, x, step) => { assert.match(x, /a pass needs all/); return act(q, step); }] }, answers: ["yes"] }); is(r, "done"); assert.equal(promptsOf(r.said, "verify").length, 2);
});
test("a reader that leaves for another branch: stopped, that branch is untouched", async () => {
  const p = place(); p.g(p.repo, "branch", "mine", "main"); const at = p.g(p.repo, "rev-parse", "mine");
  const r = await go(p, { agents: { plan: [(q, x, step) => { q.g(q.cwd, "checkout", "-q", "mine"); return act(q, step); }] } }); is(r, "blocked", /left the branch/); assert.equal(p.g(p.repo, "rev-parse", "mine"), at);
});
