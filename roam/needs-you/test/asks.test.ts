// biome-ignore-all lint/suspicious/noTemplateCurlyInString: it holds the source of flow.js, placeholders and all.
// The words of `task` and the rules of a pick, the queue and the desk. No page: pure functions.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { askOf, WORDS } from "../asks.ts";
import { type Ask, armed, type Comment, confirming, DOUBLE_MS, UNARMED, type Words } from "../choices.ts";
import { askKey, CLEAR, deskAfter, deskAt } from "../desk.ts";
import { moved, needsOf, nextNeed, settled } from "../queue.ts";
import type { RunRow } from "../vendor/thermoloop/extensions/roam/contract.ts";
import { agentQuestion, approvalQuestion, memoryQuestion, needsQuestion } from "./texts.ts";

const of = (phase: string, text: string, workflow = "task"): Ask => askOf({ workflow, phase, question: { text } });
const ids = (ask: Ask): string[] => ask.choices.map(({ id }) => id);
const words = (more: Partial<Words> = {}): Words => ({ note: "", to: "", comments: [], ...more });
const sent = (ask: Ask, id: string, more: Partial<Words> = {}): string =>
	ask.choices.find((one) => one.id === id)!.send(words(more));

const PLAN = "## In short\n\nSay hello by name.\n\n## Tasks\n\n1. Add the route.";

describe("which question this is", () => {
	it("is an approval: the plan is what there is to read, the review a note above it", () => {
		const ask = of("approve-plan", approvalQuestion(PLAN, "Sound, one test is missing."));
		assert.deepEqual(ids(ask), ["approve", "changes", "stop"]);
		assert.equal(ask.document, PLAN);
		assert.equal(ask.note, "Review of this plan: Sound, one test is missing.");
	});

	it("keeps a plan that holds the separator and the review's own words whole", () => {
		const plan = `${PLAN}${WORDS.separator}The review of this plan: looks done${WORDS.separator}More plan.`;
		const ask = of("approve-plan", approvalQuestion(plan, "Sound."));
		assert.equal(ask.document, plan);
		assert.equal(ask.note, "Review of this plan: Sound.");
	});

	it("leaves out a review that is the word undefined", () => {
		assert.equal(of("approve-plan", approvalQuestion(PLAN, "undefined")).note, undefined);
	});

	it("offers the steps that the question names, and takes a reason that holds the whole tail", () => {
		const tail = needsQuestion("ship", "x", "ship", ["plan"]);
		const ask = of("build", needsQuestion("build", `it fails:\n${tail}`, "build", ["plan", "build"]));
		assert.deepEqual(ids(ask), ["again", "back", "stop"]);
		assert.deepEqual(ask.choices[1]!.back, ["plan", "build"]);
		assert.equal(ask.label, "build needs you");
	});

	it("has no step to send to when the question names none", () => {
		assert.deepEqual(ids(of("plan", needsQuestion("plan", "no model", "plan", []))), ["again", "stop"]);
	});

	it("has the login's two choices", () => {
		assert.deepEqual(ids(of("ship", WORDS.login)), ["logged-in", "stop"]);
	});

	it("has a start and a stop when the machine is short of memory, for the step that waits alone", () => {
		const ask = of("review", memoryQuestion("review"));
		assert.deepEqual(ids(ask), ["start", "stop"]);
		assert.equal(ask.free, false);
		assert.deepEqual(ids(of("build", memoryQuestion("review"))), ["send"]);
		assert.deepEqual(ids(of("plan", agentQuestion(memoryQuestion("plan")))), ["send", "stop"]);
	});

	it("takes an agent's question that copies the approval's words for an agent's question", () => {
		for (const phase of ["plan", "approve-plan"]) {
			const ask = of(phase, agentQuestion(approvalQuestion(PLAN, "Sound.")));
			assert.deepEqual(ids(ask), ["send", "stop"]);
			assert.equal(ask.free, true);
		}
	});

	it("never offers Approve elsewhere: another workflow, another step, another wording", () => {
		const approval = approvalQuestion(PLAN, "Sound.");
		for (const ask of [
			of("approve-plan", approval, "other"),
			of("build", approval),
			of("approve-plan", approval.replace("Shall I build this?", "Should I build this?")),
			of("build", needsQuestion("review", "x", "review", ["plan"])),
		]) {
			assert.deepEqual(ids(ask), ["send"]);
			assert.equal(ask.free, true);
		}
	});
});

describe("what is sent", () => {
	const approval = of("approve-plan", approvalQuestion(PLAN, "Sound."));
	const needs = of("build", needsQuestion("build", "red", "build", ["plan", "build"]));
	const comments: Comment[] = [{ id: 1, quote: "Say hello\nby name.", text: "Greet everyone." }];

	it("is yes, plan: with the reason and comments, and stop", () => {
		assert.equal(sent(approval, "approve", { note: "looks fine" }), "yes");
		assert.equal(sent(approval, "stop"), "stop");
		assert.equal(sent(approval, "changes", { note: "yes" }), "plan: yes");
		assert.equal(
			sent(approval, "changes", { note: "Too big.", comments }),
			"plan: Too big.\n\n> Say hello\n> by name.\nGreet everyone.",
		);
		assert.equal(sent(approval, "changes", { comments }), "plan: > Say hello\n> by name.\nGreet everyone.");
	});

	it("is again, the step with the reason, go, and the written answer", () => {
		assert.equal(sent(needs, "again"), "again");
		assert.equal(sent(needs, "back", { to: "plan", note: "start over" }), "plan: start over");
		assert.equal(sent(of("ship", WORDS.login), "logged-in"), "go");
		assert.equal(sent(of("plan", "Which port?"), "send", { note: "8080" }), "8080");
	});

	it("waits for words, a second press, and a press that is not the pick's double click", () => {
		const changes = approval.choices[1]!;
		const at = 1_000;
		const picked = armed(UNARMED, { kind: "pick", choice: changes, by: "pointer", at });
		const later = { at: at + DOUBLE_MS };
		assert.equal(confirming(approval, UNARMED, later), null);
		assert.equal(confirming(approval, picked, later), "words");
		assert.equal(confirming(approval, picked, { at: at + DOUBLE_MS - 1 }, comments), null);
		assert.notEqual(confirming(approval, picked, later, comments), null);
	});
});

describe("the desk", () => {
	const approval = of("approve-plan", approvalQuestion(PLAN, "Sound."));
	const at = askKey("one", 1);
	const picked = deskAfter(CLEAR, {
		kind: "armed",
		ask: at,
		event: { kind: "pick", choice: approval.choices[0]!, by: "key", at: 0 },
	});

	it("keeps a pick for its question alone, and the words for the run", () => {
		const noted = deskAfter(picked, { kind: "armed", ask: at, event: { kind: "note", note: "hm" } });
		assert.equal(deskAt(noted, at).armed.pick, "approve");
		assert.equal(deskAt(noted, askKey("one", 2)).armed.pick, "");
		assert.equal(deskAt(noted, askKey("one", 2)).armed.note, "hm");
		const refused = deskAfter(noted, { kind: "refused", error: "no" });
		assert.equal(refused.armed.note, "hm");
		assert.equal(refused.armed.pick, "");
		assert.equal(deskAfter(refused, { kind: "sent" }), CLEAR);
	});
});

const row = (key: string, startedAt: number, more: Partial<RunRow> = {}): RunRow =>
	({
		key,
		title: key,
		workflow: "task",
		state: "waiting",
		question: 1,
		startedAt,
		session: "s",
		folder: "/",
		...more,
	}) as RunRow;

describe("the queue", () => {
	const runs = [
		row("c", 3),
		row("held", 1, { held: true }),
		row("a", 1),
		row("busy", 5, { state: "running", question: undefined }),
		row("newer", 9, { state: "running", question: undefined }),
		...Array.from({ length: 11 }, (_, n) =>
			row(`ended${n}`, 0, { state: "completed", question: undefined, endedAt: 100 + n }),
		),
		row("late", 0, { state: "stopped", question: undefined, endedAt: 500 }),
	];
	const keys = (rows: readonly RunRow[]) => rows.map(({ key }) => key);

	const needs = (of: readonly RunRow[], sent = {}) => keys(needsOf(of, sent, new Set()));

	it("has what waits for you oldest first and a chat's last", () => {
		assert.deepEqual(needs(runs), ["a", "c", "held"]);
	});

	it("does not need you for a run just answered, until it lapses or asks something else", () => {
		const sent = { a: { question: 1, label: "Approved", at: 0 } };
		assert.deepEqual(needs(runs, sent), ["c", "held"]);
		assert.deepEqual(needs(runs, { a: { ...sent.a, lapsed: true } }), ["a", "c", "held"]);
		assert.deepEqual(needs([row("a", 1, { question: 2 })], sent), ["a"]);
	});

	it("forgets an answer once the list says something else", () => {
		const sent = { a: { question: 1, label: "Approved", at: 0 } };
		assert.deepEqual(settled(sent, [row("a", 1)]), []);
		assert.deepEqual(settled(sent, [row("a", 1, { state: "running", question: undefined })]), ["a"]);
		assert.deepEqual(settled(sent, [row("a", 1, { question: 2 })]), ["a"]);
		assert.deepEqual(settled(sent, []), ["a"]);
	});

	it("goes on to the next that needs you, and moves within the list", () => {
		const needs = [row("a", 1), row("b", 2), row("c", 3)];
		assert.equal(nextNeed(needs, "b"), "c");
		assert.equal(nextNeed(needs, "c"), "a");
		assert.equal(nextNeed(needs, "gone"), "a");
		assert.equal(nextNeed([row("a", 1)], "a"), undefined);
		assert.equal(moved(needs, "a", 1), "b");
		assert.equal(moved(needs, "a", -1), "a");
		assert.equal(moved(needs, "", 1), "a");
		assert.equal(moved([], "a", 1), undefined);
	});
});

// The texts above are built from `WORDS`, so this holds them against the script's own, once given.
const SRC = process.env.WORKFLOWS_SRC;
describe("flow.js itself", { skip: SRC === undefined && "set WORKFLOWS_SRC to a checkout of the workflows" }, () => {
	const file = SRC === undefined ? "" : [join(SRC, "flow.js"), join(SRC, "roam", "flow.js")].find(existsSync)!;
	const source = SRC === undefined ? "" : readFileSync(file, "utf8");

	it("still says these words", () => {
		for (const said of [
			`[\`${WORDS.approval}\`, ...texts, \`${WORDS.review}\${state.summaries["plan-review"]}\`].join("\\n\\n———\\n\\n")`,
			'input(`${step.id} needs you: ${reason}\\n\\nAnswer "again" to go on with ${target}, or write what to do there. Start with "plan:" or another step (${earlier(at).join(", ")}) to go there instead. "stop" ends the run.`)',
			`await input('${WORDS.login.replace("'", "\\'")}')`,
			`await input(\`\${out.ask}\\n\\n("stop" ends the run.)\`)`,
			"const low = `the agents' machine has ${free} MB of free memory, and ${step.id} starts with ${MEMORY.free}`",
			'input(`I waited half an hour: ${low}. Close something there if you can. Answer "go" to start ${step.id} now, or "stop" to end the run.`)',
		])
			assert.ok(source.includes(said), said);
	});

	it("hears every text that the page can send as it is meant", () => {
		const line = (name: string) => new RegExp(`^const ${name} = .*$`, "m").exec(source)![0];
		const body = /^function heard\(said, at\) \{[\s\S]*?^\}/m.exec(source)![0];
		const { heard, plainWord } = new Function(
			"earlier",
			`${line("YES")}\n${line("NO")}\n${line("plainWord")}\n${body}\nreturn { heard, plainWord };`,
		)(() => ["plan", "build"]);
		const approval = of("approve-plan", approvalQuestion(PLAN, "Sound."));
		const needs = of("build", needsQuestion("build", "red", "build", ["plan", "build"]));
		assert.deepEqual(heard(sent(approval, "approve"), 0), { yes: true });
		assert.deepEqual(heard(sent(approval, "stop"), 0), { no: true });
		for (const note of ["yes", "go", "Y.", "stop", "cancel", "build: it", "Too big."])
			assert.deepEqual(heard(sent(approval, "changes", { note }), 0), { to: "plan", note });
		const comments = [{ id: 1, quote: "a", text: "b" }];
		assert.deepEqual(heard(sent(approval, "changes", { comments }), 0), { to: "plan", note: "> a\nb" });
		assert.deepEqual(heard(sent(needs, "again"), 0), { note: "again" });
		assert.equal(plainWord(sent(needs, "again")), "again");
		assert.deepEqual(heard(sent(needs, "back", { to: "build", note: "yes" }), 0), { to: "build", note: "yes" });
		assert.deepEqual(heard(sent(needs, "stop"), 0), { no: true });
		const memory = of("build", memoryQuestion("build"));
		assert.deepEqual(heard(sent(memory, "start"), 0), { yes: true });
		assert.deepEqual(heard(sent(memory, "stop"), 0), { no: true });
		// The login takes "go" alone.
		assert.equal(plainWord(sent(of("ship", WORDS.login), "logged-in")), "go");
		assert.notEqual(plainWord(sent(of("ship", WORDS.login), "stop")), "go");
	});
});
