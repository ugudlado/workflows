// An answer goes to the question that was read, and to no other. A full page: the run moves on while the page is open, and
// the page's own frames are held back, as on a slow line.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MOD, type Patch, world } from "./page.ts";
import { agentQuestion, approvalQuestion } from "./texts.ts";

const FIRST = "## In short\n\nThe first plan.";
const SECOND = "## In short\n\nThe second plan, with a step more.";
const TWICE = [
	["approve-plan", approvalQuestion(FIRST, "Sound.")],
	["approve-plan", approvalQuestion(SECOND, "Sound now.")],
] as const;
const APPROVE = '[data-choice="approve"]';
const DROPS: Patch = [
	"extensions/roam/server.ts",
	"answer: async (input, ctx) => {",
	'answer: async (input, ctx) => {\n\t\t\t\t\tif (process.env.NEEDS_YOU_DROP) throw new Error("the line dropped");',
];

describe("the question that was read", () => {
	it("is the only one an approval reaches, after the run moved on", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, ask, open, press, settle, seen } = it_;
		try {
			await ask("one", "Greet by name", TWICE);
			await open("one");
			await seen("The first plan.");
			await browser.click(APPROVE);
			await browser.wait('document.querySelector("[data-confirm]")');
			// The button the person is about to press.
			await browser.evaluate('window.confirmButton = document.querySelector("[data-confirm]"); 1');

			await it_.elsewhere("one", "plan: a step more");
			await browser.wait(`document.querySelector('${APPROVE}:disabled')`);
			await browser.evaluate("window.confirmButton.click()");
			await press("Enter");
			await press("1", "Digit1");
			await press("Enter");
			await seen("This run asks something new.");
			// The text that was read is still there: nothing swaps under the hand.
			await seen("The first plan.");
			assert.equal(await browser.evaluate("document.querySelector('[data-confirm]')"), null);
			await settle(1_000);
			const run = await it_.view("one");
			assert.equal(run.question?.id, 2);
			assert.equal(run.state, "waiting");

			await browser.evaluate(
				"[...document.querySelectorAll('button')].find((one) => one.textContent === 'Show it').click()",
			);
			await seen("The second plan");
			await browser.wait(`document.querySelector('${APPROVE}:not([disabled])')`);
			// The pick did not come along.
			assert.equal(
				await browser.evaluate(`document.querySelector('${APPROVE}').getAttribute("aria-pressed")`),
				"false",
			);
			await it_.decide("approve");
			assert.deepEqual(await it_.said("one"), ["plan: a step more", "yes"]);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("is the one that a read held back until after the change brings", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, ask, open, settle, seen } = it_;
		try {
			await ask("zero", "Count words", [["approve-plan", approvalQuestion("Another plan.", "Sound.")]]);
			await ask("one", "Greet by name", TWICE);
			await open("zero");
			await seen("Another plan.");
			await browser.evaluate(`window.holding = '{"key":"one"}'`);
			await browser.click(it_.run("one"));
			await browser.wait("window.held.length > 0");
			await it_.elsewhere("one", "plan: a step more");
			await settle(1_500);
			// Nothing is read yet, so there is nothing to decide, whatever the list says.
			assert.equal(await browser.evaluate("document.querySelector('[data-choice]')"), null);
			await browser.evaluate("window.letGo()");
			await seen("The second plan");
			assert.equal(
				await browser.evaluate('document.querySelector("main").textContent.includes("The first plan")'),
				false,
			);
			assert.equal((await it_.view("one")).question?.id, 2);
			await it_.decide("approve");
			assert.deepEqual(await it_.said("one"), ["plan: a step more", "yes"]);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("is not the one that an old draft goes to by a key", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, ask, open, press, settle, seen } = it_;
		const showIt = "[...document.querySelectorAll('button')].find((one) => one.textContent === 'Show it')";
		try {
			await ask("one", "Greet by name", [
				["plan", agentQuestion("Which port?")],
				["plan", agentQuestion("Which host?")],
			]);
			await open("one");
			await seen("Which port?");
			await browser.type("[data-reason]", "8080");
			await it_.elsewhere("one", "9090");
			await seen("This run asks something new.");
			await browser.evaluate(`${showIt}.focus()`);
			await press("Enter");
			await seen("Which host?");
			// The second press of a double one: the draft was written for the port.
			await press("Enter");
			await browser.evaluate('document.querySelector("[data-reason]").focus()');
			await press("Enter", "Enter", MOD);
			await settle(1_000);
			assert.equal((await it_.view("one")).question?.id, 2);
			assert.equal(await browser.evaluate('document.querySelector("[data-reason]").value'), "8080");
			await seen("This draft is from an earlier question.");
			// Words written here are sent by the key.
			await browser.type("[data-reason]", " on localhost");
			await press("Enter", "Enter", MOD);
			assert.equal((await it_.said("one")).at(0), "9090");
			assert.match((await it_.said("one")).at(1)!, /localhost/);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("refuses an answer on its way when the run moved on, and keeps the reason", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, ask, open, settle, seen } = it_;
		try {
			await ask("one", "Greet by name", TWICE);
			await open("one");
			await seen("The first plan.");
			await browser.click('[data-choice="changes"]');
			await browser.type("[data-reason]", "Say who is greeted.");
			await browser.evaluate(`window.holding = '"question":'`);
			await settle(400);
			await browser.click("[data-confirm]");
			await browser.wait("window.held.length > 0");
			await seen("Sending: Request changes");
			await browser.wait(`document.querySelector('${APPROVE}:disabled')`);
			await it_.elsewhere("one", "plan: a step more");
			await browser.evaluate("window.letGo()");
			await seen("This was already answered.");
			await seen("This run asks something new.");
			const run = await it_.view("one");
			assert.equal(run.question?.id, 2);

			await browser.evaluate(
				"[...document.querySelectorAll('button')].find((one) => one.textContent === 'Show it').click()",
			);
			await seen("The second plan");
			await browser.click('[data-choice="changes"]');
			await browser.wait('document.querySelector("[data-reason]")?.value === "Say who is greeted."');
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it(
		"says when an answer was not sent, and when the run was answered or stopped elsewhere",
		{ timeout: 110_000 },
		async () => {
			const it_ = await world({ patches: [DROPS], allowWarnings: "an answer fails on purpose" });
			const { browser, ask, open, seen } = it_;
			try {
				const one = [["approve-plan", approvalQuestion(FIRST, "Sound.")]] as const;
				await ask("one", "Greet by name", one);
				await ask("two", "Count words", one, { busy: true });
				await ask("three", "Dark mode", one);
				await open("one");
				await seen("The first plan.");
				await browser.click('[data-choice="changes"]');
				await browser.type("[data-reason]", "Smaller.");
				process.env.NEEDS_YOU_DROP = "1";
				await it_.settle(400);
				await browser.click("[data-confirm]");
				await seen("Not sent. Try again.");
				delete process.env.NEEDS_YOU_DROP;
				assert.equal(await browser.evaluate('document.querySelector("[data-reason]")'), null);
				assert.equal((await it_.view("one")).question?.id, 1);
				await it_.decide("changes");
				assert.deepEqual(await it_.said("one"), ["plan: Smaller."]);

				await browser.click(it_.run("two"));
				await browser.wait(`document.querySelector('${APPROVE}:not([disabled])')`);
				await it_.elsewhere("two", "yes");
				await seen("This was answered elsewhere.");
				await browser.wait(`document.querySelector('${APPROVE}:disabled')`);

				await browser.click(it_.run("three"));
				await browser.wait(`document.querySelector('${APPROVE}:not([disabled])')`);
				await it_.runs((runs, ctx) => runs.stop({ key: "three" }, ctx));
				await seen("This run was stopped.");
				assert.equal(await browser.evaluate("document.querySelector('[data-confirm]')"), null);

				// One that ran to its end.
				await ask("four", "Sort the list", one);
				await browser.click(it_.run("four"));
				await browser.wait(`document.querySelector('${APPROVE}:not([disabled])')`);
				await it_.elsewhere("four", "yes");
				await seen("This run has ended.");

				await ask("five", "Trim the names", one);
				await browser.click(it_.run("five"));
				await browser.wait(`document.querySelector('${APPROVE}:not([disabled])')`);
				await it_.runs((runs, ctx) => runs.stop({ key: "five" }, ctx));
				await it_.runs((runs, ctx) => runs.remove({ key: "five" }, ctx));
				await seen("This run is gone.");
				await browser.wait(`document.querySelector('${APPROVE}:disabled')`);
			} finally {
				delete process.env.NEEDS_YOU_DROP;
				await it_.close();
			}
		},
	);
});
