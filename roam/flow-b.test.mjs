import { test } from "./flow.harness.mjs"; import assert from "node:assert/strict"; import { writeFileSync, rmSync, mkdirSync, chmodSync, existsSync, readFileSync } from "node:fs";
import { place, go, pr, remote, promptsOf, act, write } from "./flow.harness.mjs";
const last = (r) => r.result.report.join("\n"); const is = (r, status, words = /./) => { assert.equal(r.result.status, status, JSON.stringify(r.result)); assert.match(last(r), words); };
const none = () => assert.fail("no agent may run"); const quick = { plan: [{ kind: "quick" }] };
const doing = (f, given) => (q, x, step) => { const y = act(q, step, given); f(q, x); return y; };
const merge = (p, file, text) => { p.g(p.repo, "reset", "-q", "--hard", "origin/main"); writeFileSync(`${p.repo}/${file}`, text); p.g(p.repo, "add", file); p.g(p.repo, "commit", "-q", "--allow-empty", "-m", "two"); p.g(p.repo, "push", "-q", "origin", "main"); };
test("failing checks go back to the builder before any review; the third time to the person; again gives new tries", async () => {
  const bad = doing((q) => write(q, "a.txt", "worse\n")); const p = place();
  const r = await go(p, { agents: { ...quick, build: [bad, bad, bad, bad, {}] }, answers: ["again"] });
  is(r, "done"); assert.equal(promptsOf(r.said, "review").length, 1); assert.match(promptsOf(r.said, "build")[1], /npm run -s test` fails[\s\S]*exit 1/); assert.match(r.said.questions[0], /check needs you/);
  const s = await go(place(), { agents: { ...quick, build: [bad] }, answers: ["stop"] }); is(s, "stopped", /stopped it at check/);
});
test("a check that repairs tracked files has not passed; a hook that refuses the commit goes to the builder", async () => {
  const r = await go(place(), { agents: { plan: [{ kind: "quick", checks: "! grep -q ^w a.txt || echo good > a.txt" }], build: [doing((q) => write(q, "a.txt", "w\n")), {}] } }); is(r, "done"); assert.match(promptsOf(r.said, "build")[1], /nothing to repair/);
  const p = place(); writeFileSync(`${p.repo}/.git/hooks/pre-commit`, "#!/bin/sh\ngrep -q good a.txt || { echo hook says no >&2; exit 1; }"); chmodSync(`${p.repo}/.git/hooks/pre-commit`, 0o755);
  const s = await go(p, { agents: { ...quick, build: [doing((q) => write(q, "a.txt", "w\n")), {}] } }); is(s, "done"); assert.match(promptsOf(s.said, "build")[1], /hook says no/);
});
test("no checks: the reviewer is told; nothing changed: it ends without a review", async () => {
  const r = await go(place(), { agents: { plan: [{ kind: "quick", checks: "" }] } }); is(r, "done"); assert.match(promptsOf(r.said, "review")[0], /no checks that the workflow could run/);
  const p = place(); const s = await go(p, { agents: { ...quick, build: [{ nothing: true, summary: "it was there" }], review: [none] } }); is(s, "done", /Nothing had to change\. it was there/); assert.deepEqual(remote(p), ["main"]);
});
test("a lock file, .github, a migration or a binary are never quick", async () => {
  for (const [file, text] of [["package-lock.json", "{}"], [".github/w.yml", "a"], ["db/migrations/1.sql", "a"], ["x.bin", Buffer.from([0, 1, 2, 0])]]) {
    const r = await go(place(), { agents: { plan: [{ kind: "quick" }, { kind: "change" }], build: [doing((q) => { if (file.includes("/")) mkdirSync(`${q.cwd}/${file.replace(/\/[^/]*$/, "")}`, { recursive: true }); write(q, file, text); })] }, answers: ["stop"] });
    is(r, "stopped"); assert.match(promptsOf(r.said, "plan")[1], /built as a quick change, but[\s\S]*thrown away\. Plan it as a `change`/);
  }
});
test("quick again after the work began is refused, so nothing goes on without the approval", async () => {
  const r = await go(place(), { agents: { plan: [{ kind: "quick" }, (q, x, step) => act(q, step, { kind: "quick" }), (q, x, step) => { assert.match(x, /only for a first plan/); return act(q, step, { kind: "change" }); }], build: [{ status: "failed", summary: "can't work" }] }, answers: ["stop"] });
  is(r, "stopped"); assert.match(r.said.questions[0], /Shall I build/);
});
const memory = (p, mb) => writeFileSync(`${p.root}/free`, `${mb}\n`); const worse = (mb) => doing((q) => { write(q, "a.txt", "worse\n"); memory(q, mb); });
test("a step waits for free memory, one line says so, and it then starts with what it was sent back for", async () => {
  const p = place(); let slept = 0; p.sleep = (ms) => { assert.equal(ms, 60_000); if (++slept === 3) memory(p, 2100); };
  const r = await go(p, { agents: { ...quick, build: [worse(2099), {}] } });
  is(r, "done"); assert.equal(slept, 3); assert.equal(r.said.questions.length, 0); assert.match(promptsOf(r.said, "build")[1], /npm run -s test` fails/);
  assert.deepEqual(r.said.log.filter((line) => /waits/.test(line)), ["build waits: the agents' machine has 2099 MB of free memory, and build starts with 2100"]);
});
test("after half an hour without memory the person decides: stop, or start with nothing lost", async () => {
  const p = place(); let slept = 0; p.sleep = () => { slept++; }; const agents = { ...quick, build: [worse(700), doing((q) => memory(q, 9000))] };
  const lastly = () => { assert.equal(slept, 30); return "go"; };
  const r = await go(p, { agents, answers: ["no", "wait", lastly] });
  is(r, "done"); assert.equal(r.said.questions.length, 3); assert.equal(promptsOf(r.said, "build").length, 2); assert.match(r.said.questions[0], /half an hour: the agents' machine has 700 MB/); assert.match(promptsOf(r.said, "build")[1], /npm run -s test` fails/);
  assert.deepEqual(r.said.next.map(([step, next]) => [step, next]), [["build", "free memory"], ["build", "check"]]);
  const q = place(); q.sleep = () => {}; const s = await go(q, { agents, answers: ["stop"] });
  is(s, "stopped", /stopped it at build: [^]*700 MB[^]*The work is on feature\/make-a-txt-good/); assert.equal(promptsOf(s.said, "build").length, 1);
});
test("the default branch moves on: rebased and checked again; a conflict goes to the builder and is reviewed again", async () => {
  const p = place(); const r = await go(p, { agents: { ...quick, review: [doing(() => merge(p, "other", "x"))] } }); is(r, "done"); p.g(p.repo, "fetch", "-q"); assert.equal(p.g(p.repo, "diff", "--name-only", "origin/main", "origin/feature/make-a-txt-good"), "a.txt");
  const c = place(); let once = 0;
  const s = await go(c, { agents: { ...quick, build: [{}, (q, x, step) => { try { q.g(q.cwd, "rebase", "refs/remotes/origin/main"); } catch { write(q, "a.txt", "good both\n"); q.g(q.cwd, "add", "-A"); q.g(q.cwd, "-c", "core.editor=true", "rebase", "--continue"); } return act(q, step, { nothing: true }); }], review: [doing(() => { if (!once++) merge(c, "a.txt", "bad other\n"); }), {}] } });
  is(s, "done"); assert.match(promptsOf(s.said, "build")[1], /conflicts with it/); assert.equal(promptsOf(s.said, "review").length, 2); c.g(c.repo, "fetch", "-q"); assert.equal(c.g(c.repo, "show", "origin/feature/make-a-txt-good:a.txt"), "good both"); assert.equal(c.g(c.repo, "merge-base", "origin/main", "origin/feature/make-a-txt-good"), c.g(c.repo, "rev-parse", "origin/main"));
});
test("a question of the planner goes to the person, the answer to its chat; it is not a failure", async () => {
  const ask = { kind: "await_input", ask: "Which file?" }; const r = await go(place(), { agents: { plan: [ask, ask, ask, { kind: "quick" }] }, answers: ["a.txt", "a", "b"] });
  is(r, "done"); assert.match(r.said.questions[0], /Which file\?/); assert.match(promptsOf(r.said, "plan")[1], /person said: a\.txt/); assert.match(promptsOf(r.said, "build")[0], /person said: b/);
});
test("a bad answer or a missing file: one repair in the chat, then the person", async () => {
  const r = await go(place(), { agents: { plan: [() => "none }", (q, x, step) => { assert.match(x, /not complete[\s\S]*JSON/); return act(q, step, { kind: "quick" }); }], verify: [{ texts: { "pr.md": null } }, (q, x, step) => act(q, step, { texts: { "pr.md": null } })] }, answers: ["stop"] });
  is(r, "stopped"); assert.match(r.said.questions[0], /review needs you[\s\S]*pr\.md is missing/);
});
test("under way, a bad ticket, no identity, a moved start: stopped, nothing pushed", async () => {
  const p = place(); p.g(p.repo, "push", "-q", "origin", "origin/main:refs/heads/fix/ABC-1-other"); const no = { ...quick, build: [none] };
  is(await go(p, { agents: no, args: { ticket: "ABC-1" } }), "stopped", /exists on GitHub/); is(await go(place(), { agents: no, args: { ticket: "x; rm" } }), "stopped", /not a ticket/);
  const l = place(); l.g(l.repo, "branch", "feature/make-a-txt-good"); is(await go(l, { agents: no }), "stopped", /exists in this repository/);
  const i = place(); i.g(i.repo, "config", "--unset", "user.email"); is(await go(i, { agents: no }), "stopped", /no identity/);
  const m = place(); m.g(m.cwd, "commit", "-q", "--allow-empty", "-m", "mine"); is(await go(m, { agents: { plan: [none] } }), "stopped", /not on the commit/);
});
test("a branch that the person gave is kept; GitHub not logged in: ready to push, nothing pushed, nobody asked", async () => {
  const p = place({ branch: "mine" }); const r = await go(p, { agents: quick }); is(r, "done"); assert.ok(remote(p).includes("mine")); assert.match(pr(p), /--base\nmain\n/);
  const q = place(); rmSync(`${q.root}/in`); const s = await go(q, { agents: quick }); const head = q.g(q.cwd, "rev-parse", "HEAD"); const branch = q.g(q.cwd, "branch", "--show-current");
  is(s, "done", new RegExp(`^Ready to push: the reviewed commit ${head.slice(0, 12)} is on ${branch} in .*do not log in here.*git fetch <this machine>:\\S+ ${head} && git push origin ${head}:refs/heads/${branch}\`, then \`gh pr create --draft --fill --head ${branch} --base main\``));
  assert.deepEqual(s.said.questions, []); assert.deepEqual(remote(q), ["main"]); assert.ok(!existsSync(`${q.root}/pr`));
});
test("the base moved and the push fails: again goes on, with the same change", async () => {
  let once = 0; const p = place(); const hook = `${p.root}/origin.git/hooks/pre-receive`;
  const r = await go(p, { agents: { ...quick, review: [doing(() => { if (once++) return; merge(p, "other", "x"); writeFileSync(hook, "#!/bin/sh\nexit 1"); chmodSync(hook, 0o755); })] }, answers: [() => { rmSync(hook); return "again"; }] });
  is(r, "done"); assert.match(r.said.questions[0], /refused the push/); assert.equal(promptsOf(r.said, "review").length, 1);
});
test("the rebased commit fails its checks: it goes to the builder and is not pushed, also after a new pass", async () => {
  const p = place(); let once = 0; const r = await go(p, { agents: { plan: [{ kind: "quick", checks: "[ ! -f other ] || ! grep -q good a.txt" }], review: [doing(() => { if (!once++) merge(p, "other", "x"); }), {}] }, answers: ["stop"] });
  is(r, "stopped"); assert.match(promptsOf(r.said, "build")[1], /moved on\. On top of it/); assert.deepEqual(remote(p), ["main"]);
});
test("checks that fail without the change too: the reviewer judges, nobody goes in circles", async () => {
  const p = place(); const r = await go(p, { agents: { plan: [{ kind: "quick", checks: "echo old trouble; exit 3" }] } }); is(r, "done"); assert.equal(promptsOf(r.said, "build").length, 1); assert.match(promptsOf(r.said, "review")[0], /on the start commit too[\s\S]*old trouble/);
});
test("a person who sends a failing quick change to the plan: what was built is gone first", async () => {
  const p = place(); let at; const r = await go(p, { agents: { plan: [{ kind: "quick" }, (q, x, step) => { at = q.g(q.cwd, "rev-parse", "HEAD"); assert.match(x, /another way[\s\S]*thrown away/); return act(q, step); }], build: [doing((q) => write(q, "a.txt", "worse\n"))] }, answers: ["plan: do it another way", "stop"] });
  is(r, "stopped"); assert.equal(at, p.g(p.repo, "rev-parse", "origin/main"));
});
test("a builder that leaves for another branch and fails: stopped, that branch is untouched", async () => {
  const p = place(); p.g(p.repo, "branch", "mine", "main"); const at = p.g(p.repo, "rev-parse", "mine");
  const r = await go(p, { agents: { ...quick, build: [(q, x, step) => { q.g(q.cwd, "checkout", "-q", "mine"); return act(q, step, { nothing: true, status: "failed" }); }] } }); is(r, "blocked", /left the branch/); assert.equal(p.g(p.repo, "rev-parse", "mine"), at);
});
const STANDARD = { plan: "claude-code/opus", "check-answer": "claude-code/fable", "plan-review": "claude-code/fable", build: "claude-code/sonnet", review: "claude-code/fable", verify: "claude-code/fable" };
const lineOf = (on) => `Models: ${Object.entries(on).map(([id, name]) => `${id} ${name}`).join(", ")}`;
test("without a role each step has the model of the YAML, and `*` does not count", async () => {
  const r = await go(place(), { answers: ["yes"], config: { roles: { "*": { model: "claude-code/haiku" }, reviewer: { model: "claude-code/haiku" } } } });
  assert.equal(r.result.status, "done"); const { "check-answer": _, ...ran } = STANDARD; assert.deepEqual(r.said.on, ran); assert.equal(r.said.log[0], lineOf(STANDARD));
});
test("the role of a step gives its model, also one with a slash in the id; the line says what ran", async () => {
  const roles = { plan: { model: "codex/gpt-6" }, build: { model: "opencode/zai/glm-6" }, review: { thinking: "high" }, verify: { model: "claude-code/opus" } };
  const r = await go(place(), { answers: ["yes"], config: { roles } });
  assert.equal(r.result.status, "done"); assert.deepEqual(r.said.on, { plan: "codex/gpt-6", "plan-review": "claude-code/fable", build: "opencode/zai/glm-6", review: "claude-code/fable", verify: "claude-code/opus" });
  assert.equal(r.said.log[0], lineOf({ ...STANDARD, plan: "codex/gpt-6", build: "opencode/zai/glm-6", verify: "claude-code/opus" }));
});
const LOCAL = ["prepare", "plan", "plan-review", "approve-plan", "build", "check", "review", "ship"];
for (const [name, given, args, asks] of [["a repository without a remote", { origin: false }, {}, 1], ["`local` in a repository with a remote", {}, { local: true }, 0]])
  test(`${name}: planned, approved, built and reviewed as always, and the change stays on this machine`, async () => {
    const p = place(given); const before = p.g(p.repo, "show-ref"); const r = await go(p, { answers: ["yes"], args });
    is(r, "done", /No pull request: the change stays on this machine, on feature\/make-a-txt-good in /); assert.match(last(r), /Goal check: 2\/2/); assert.deepEqual(r.said.steps, LOCAL);
    assert.equal(p.g(p.cwd, "rev-list", "--count", `${p.start}..feature/make-a-txt-good`), "1"); assert.match(p.g(p.cwd, "show", "HEAD:a.txt"), /^good/);
    // `origin` is only asked for, once, and nothing calls GitHub.
    const out = r.said.cmds.filter((cmd) => /origin|git (fetch|push|ls-remote)|\bgh\b/.test(cmd)); assert.ok(out.length <= asks && out.every((cmd) => cmd === "git remote get-url origin"), out.join("\n"));
    assert.equal(existsSync(`${p.root}/calls`), false); assert.equal(pr(p), undefined);
    if (args.local) { assert.deepEqual(remote(p), ["main"]); assert.equal(p.g(p.repo, "show-ref").split("\n").filter((l) => /origin/.test(l)).join(), before.split("\n").filter((l) => /origin/.test(l)).join()); }
  });
test("without a remote a stop at the plan builds nothing", async () => {
  const p = place({ origin: false }); const s = await go(p, { answers: ["stop"] }); is(s, "stopped"); assert.equal(p.g(p.cwd, "rev-parse", "HEAD"), p.start);
});
