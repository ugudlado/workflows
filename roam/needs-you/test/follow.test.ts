// A run followed on its page: the line and the steps live, and the decision read apart from them. A full page on a real
// server: the run moves on while the page is open, and the page's own frames and the server's replies are held or fail.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gate, MOD, type Patch, type World, world } from "./page.ts";
import { approvalQuestion } from "./texts.ts";

const FIRST = "## In short\n\nThe first plan.";
const SECOND = "## In short\n\nThe second plan, with a step more.";
const ask = (plan: string) => `said.push(await input(${JSON.stringify(approvalQuestion(plan, "Sound."))}));`;
const APPROVAL_1 = ['phase("approve-plan");', ask(FIRST)];
/** The second question, after a step between, so the line shows that the approval ran twice. */
const APPROVAL_2 = ['phase("plan"); await sh(["true"]);', 'phase("approve-plan");', ask(SECOND)];
const BUSY = "await sleep(600_000);";

const APPROVE = '[data-choice="approve"]';
const DOC = 'document.querySelector("[data-document]")?.textContent ?? ""';
const BUTTON = (name: string) =>
	`[...document.querySelectorAll("button")].find((one) => one.textContent === ${JSON.stringify(name)})`;

const PATCHES: readonly Patch[] = [
	[
		"extensions/roam/server.ts",
		"show: (input, ctx) => readIn(",
		// The read of the question has no wait, the loop's read has one.
		'show: (input, ctx) => process.env[input.wait === undefined ? "NEEDS_YOU_AWAY" : "NEEDS_YOU_DEAF"] ? Promise.reject(new Error("away")) : readIn(',
	],
	[
		"extensions/roam/server.ts",
		"runs.show(input, root)",
		// A wait that ends at once: the run's host died, and its record still says that it runs.
		"runs.show(process.env.NEEDS_YOU_DIED ? { key: input.key } : input, root)",
	],
	[
		"extensions/roam/server.ts",
		"report: ({ runs }, ctx) => store.report({ session, runs }, ctx),",
		"report: ({ runs }, ctx) => process.env.NEEDS_YOU_LAG ? Promise.resolve(null) : store.report({ session, runs }, ctx),",
	],
];
const ENV = ["NEEDS_YOU_AWAY", "NEEDS_YOU_DEAF", "NEEDS_YOU_DIED", "NEEDS_YOU_LAG"];

async function on(test: (it_: World) => Promise<void>, script?: readonly string[]) {
	const it_ = await world({
		patches: PATCHES,
		allowWarnings: "reads fail on purpose",
		...(script === undefined ? {} : { script }),
	});
	try {
		await test(it_);
	} finally {
		for (const name of ENV) delete process.env[name];
		await it_.close();
	}
}

/** How often the page has read the question of the run `one`. */
const reads = ({ browser }: World) =>
	browser.evaluate<number>(`window.sent.filter((frame) => frame.includes('{"key":"one"}')).length`);
const press = async ({ browser, until }: World, name: string) => {
	await until(BUTTON(name));
	await browser.evaluate(`${BUTTON(name)}.click()`);
};
const step = (id: string, state?: string) =>
	`document.querySelector('[data-step="${id}"]${state === undefined ? "" : `[data-state="${state}"]`}')`;
const has = (text: string) => `document.querySelector("main").textContent.includes(${JSON.stringify(text)})`;
const ready = `document.querySelector('${APPROVE}:not([disabled])')`;
/** Sends Enter and the key that confirms in the field, and the number that picks Approve. */
async function everyKey({ press: key }: World) {
	await key("1", "Digit1");
	await key("Enter");
	await key("Enter", "Enter", MOD);
}

describe("two reads, kept apart", () => {
	it("keeps the question that is held while the live read brings the next one", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, until, settle } = it_;
			await start("one", "Greet by name", [...APPROVAL_1, ...APPROVAL_2]);
			await open("one");
			await until(`(${DOC}).includes("The first plan.")`);
			await browser.click(APPROVE);
			await it_.elsewhere("one", "plan: a step more");
			// The live read has brought the run: the line says that the approval ran twice.
			await until(`${step("approve-plan", "waiting")}?.getAttribute("aria-label").includes("ran 2 times")`);
			await settle(1_500);
			assert.match(await browser.evaluate<string>(DOC), /The first plan\./);
			assert.doesNotMatch(await browser.evaluate<string>(DOC), /second plan/);
			assert.deepEqual(
				await browser.evaluate(
					"[...document.querySelectorAll('[data-choice]')].map((one) => [one.dataset.choice, one.disabled])",
				),
				[
					["approve", true],
					["changes", true],
					["stop", true],
				],
			);
			await until(has("This run asks something new."));
			await everyKey(it_);
			await settle(1_000);
			assert.match((await it_.view("one")).question!.text, /second plan/);

			await press(it_, "Show it");
			await until(`(${DOC}).includes("The second plan")`);
			await until(ready);
			await it_.decide("approve");
			assert.deepEqual(await it_.said("one"), ["plan: a step more", "yes"]);
			assert.deepEqual(browser.errors, []);
		}),
	);

	it("shows the question of a followed run by itself, and an answer reaches exactly it", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, pass, until } = it_;
			await start("one", "Greet by name", ['phase("plan");', gate("go"), ...APPROVAL_1]);
			await open("one");
			await until(step("plan", "working"));
			assert.equal(await browser.evaluate("document.querySelector('[data-choice]')"), null);
			await browser.evaluate("window.focused = document.activeElement; 1");
			pass("go");
			await until(`(${DOC}).includes("The first plan.")`);
			await until(ready);
			// Focus does not move when a question comes by itself.
			assert.equal(await browser.evaluate("document.activeElement === window.focused"), true);
			await it_.decide("approve");
			assert.deepEqual(await it_.said("one"), ["yes"]);
			assert.deepEqual(browser.errors, []);
		}),
	);

	it("answers the later question when the read that it started was held back", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, pass, until, settle } = it_;
			await start("one", "Greet by name", ['phase("plan");', gate("go"), ...APPROVAL_1, ...APPROVAL_2]);
			await open("one");
			await until(step("plan", "working"));
			await browser.evaluate(`window.holding = '{"key":"one"}'`);
			pass("go");
			await until("window.held.length > 0");
			await it_.elsewhere("one", "plan: a step more");
			await settle(1_500);
			assert.equal(await browser.evaluate("document.querySelector('[data-choice]')"), null);
			assert.equal(await browser.evaluate(has("The first plan")), false);
			await browser.evaluate("window.letGo()");
			await until(`(${DOC}).includes("The second plan")`);
			assert.equal(await browser.evaluate(has("The first plan")), false);
			await until(ready);
			await it_.decide("approve");
			assert.deepEqual(await it_.said("one"), ["plan: a step more", "yes"]);
			assert.deepEqual(browser.errors, []);
		}),
	);

	it("does not bring back an answered question while the list lags, and reads no more", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, until, settle } = it_;
			await start("one", "Greet by name", [...APPROVAL_1, ...APPROVAL_2, BUSY]);
			await open("one");
			await until(`(${DOC}).includes("The first plan.")`);
			await it_.elsewhere("one", "plan: a step more");
			await press(it_, "Show it");
			await until(`(${DOC}).includes("The second plan")`);
			await until(ready);
			const before = await reads(it_);
			process.env.NEEDS_YOU_LAG = "1";
			await it_.decide("approve");
			await until(`document.querySelector('[data-group="rest"] [data-run="one"]')`);
			await settle(3_000);
			assert.equal(await reads(it_), before);
			assert.equal(await browser.evaluate("document.querySelector('[data-choice], [data-document]')"), null);

			// Ten seconds on, the list still says that it waits with that question: it needs the person again.
			await until(`document.querySelector('[data-group="needs"] [data-run="one"]')`);
			await until(has("This run still asks the question you answered."));
			assert.equal(await reads(it_), before);
			assert.equal(await browser.evaluate("document.querySelector('[data-choice]')"), null);
			await press(it_, "Show it");
			await until(`!(${has("This run still asks the question you answered.")})`);
			assert.equal(await reads(it_), before + 1);
			assert.deepEqual(browser.errors, []);
		}),
	);

	it("starts no second read for a row that lags behind a read without a question", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, until, settle } = it_;
			await start("one", "Greet by name", [...APPROVAL_1, BUSY]);
			await open();
			await until(`document.querySelector('[data-group="needs"] [data-run="one"]')`);
			process.env.NEEDS_YOU_LAG = "1";
			await it_.elsewhere("one", "yes");
			await open("one");
			await until(step("approve-plan"));
			await settle(3_000);
			assert.equal(await reads(it_), 1);
			assert.equal(await browser.evaluate("document.querySelector('[data-choice]')"), null);
			assert.deepEqual(browser.errors, []);
		}),
	);

	it("says that an automatic read failed, and does not repeat it by itself", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { start, open, pass, until, settle } = it_;
			await start("one", "Greet by name", ['phase("plan");', gate("go"), ...APPROVAL_1]);
			await open("one");
			await until(step("plan", "working"));
			const before = await reads(it_);
			process.env.NEEDS_YOU_AWAY = "1";
			pass("go");
			await until(has("Could not read this run. Its machine may be away."));
			await settle(7_000);
			assert.equal(await reads(it_), before + 1);
			delete process.env.NEEDS_YOU_AWAY;
			await press(it_, "Try again");
			await until(`(${DOC}).includes("The first plan.")`);
			await until(ready);
		}),
	);

	it(
		"sends nothing by a key with an earlier step shown, and marks a new question without moving the view",
		{ timeout: 110_000 },
		() =>
			on(async (it_) => {
				const { browser, start, open, until, settle } = it_;
				await start("one", "Greet by name", ['phase("plan"); await sh(["true"]);', ...APPROVAL_1, ...APPROVAL_2]);
				await open("one");
				await until(`(${DOC}).includes("The first plan.")`);
				await until(ready);
				await browser.click(APPROVE);
				await until('document.querySelector("[data-confirm]")');

				// Enter on the current step presses that step, and confirms nothing; the pick stays.
				await browser.evaluate(`${step("approve-plan")}.focus()`);
				await it_.press("Enter");
				await settle(1_000);
				const first = (await it_.view("one")).question!.id;
				assert.match((await it_.view("one")).question!.text, /first plan/);
				assert.equal(await browser.evaluate("document.querySelector('[data-confirm]') !== null"), true);

				await browser.click('[data-step="plan"]');
				await until(BUTTON("Back to now"));
				assert.equal(
					await browser.evaluate(
						"document.querySelector('[data-choice], [data-confirm], [data-document], [data-reason]')",
					),
					null,
				);
				await settle(400);
				await everyKey(it_);
				await it_.press("r", "KeyR");
				await settle(1_000);
				assert.equal((await it_.view("one")).question?.id, first);

				await browser.evaluate("window.focused = document.activeElement; 1");
				await it_.elsewhere("one", "plan: a step more");
				await until(`${step("approve-plan", "waiting")}?.getAttribute("aria-label").includes("ran 2 times")`);
				await until(
					`[...document.querySelectorAll("[aria-live]")].some((one) => one.textContent.includes("Your approval waits for you"))`,
				);
				assert.equal(await browser.evaluate(`${BUTTON("Back to now")} !== undefined`), true);
				assert.equal(await browser.evaluate("document.querySelector('[data-document]')"), null);
				assert.equal(await browser.evaluate("document.activeElement === window.focused"), true);
				await everyKey(it_);
				await settle(1_000);
				assert.match((await it_.view("one")).question!.text, /second plan/);

				// Back to now: the question that was held, locked, and the pick is gone.
				await press(it_, "Back to now");
				await until(`(${DOC}).includes("The first plan.")`);
				await until(has("This run asks something new."));
				assert.equal(await browser.evaluate("document.querySelector('[data-confirm]')"), null);
				assert.deepEqual(browser.errors, []);
			}),
	);
});

describe("following a run", () => {
	const shown = 'document.querySelector("[data-view]")?.textContent ?? ""';
	const time = (id: string) => `${step(id)}.getAttribute("aria-label")`;
	const STEPS = ['phase("plan");', gate("a"), 'phase("build");', gate("b"), 'phase("check");', gate("c")];

	it("shows a new step without a reload, its clock, an earlier step, and no step to come", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, pass, until, settle } = it_;
			await start("one", "Greet by name", STEPS);
			await open("one");
			await until(step("plan", "working"));
			assert.equal(await browser.evaluate(`${step("plan")}.getAttribute("aria-current")`), "step");
			const then = await browser.evaluate<string>(time("plan"));
			await settle(2_500);
			assert.notEqual(await browser.evaluate<string>(time("plan")), then);
			await browser.evaluate("window.loaded = true");

			pass("a");
			// Within 10 s, as the page stands.
			await until(step("build", "working"), 10_000);
			await until(step("plan", "done"));
			assert.equal(await browser.evaluate("window.loaded"), true);
			await until(`(${shown}).includes("[ ! -f b ]")`);

			assert.equal(await browser.evaluate(`${step("check", "todo")}.disabled`), true);
			await browser.evaluate(`${step("check")}.click()`);
			assert.match(await browser.evaluate<string>(shown), /! -f b /);
			await browser.click('[data-step="plan"]');
			await until(`(${shown}).includes("[ ! -f a ]")`);
			assert.doesNotMatch(await browser.evaluate<string>(shown), /! -f b /);
			pass("b");
			await until(step("check", "working"));
			// The view stays where the person put it.
			assert.match(await browser.evaluate<string>(shown), /! -f a /);
			await press(it_, "Back to now");
			await until(`(${shown}).includes("[ ! -f c ]")`);
			pass("c");
			await until(`(${shown}).includes("Done")`);
			await browser.click('[data-step="plan"]');
			await press(it_, "Back to the result");
			await until(`(${shown}).includes("Done")`);
			assert.equal(await browser.evaluate(step("ship")), null);
			assert.deepEqual(browser.errors, []);
		}),
	);

	it("shows the one of two agents that still works, and the other one at a press", { timeout: 110_000 }, () =>
		on(
			async (it_) => {
				const { browser, start, open, pass, until, settle } = it_;
				const agents = () =>
					browser.evaluate(
						'[...document.querySelectorAll("[data-agent]")].map((one) => one.textContent + (one.getAttribute("aria-pressed") === "true" ? " *" : ""))',
					);
				const show = (role: string) => browser.click(`[data-agent="${role}"]`);
				await start("one", "Greet by name", [
					'phase("plan");',
					'await session({ as: "plan" }).ask("Plan the work");',
					'phase("review");',
					'const goals = session({ as: "verify" });',
					'await parallel([() => session({ as: "review" }).ask("Read the code"), async () => { await goals.ask("Check the goals"); await goals.ask("And once more"); }]);',
					gate("fixes"),
				]);
				await open("one");
				await until(`document.querySelector('[data-agent="review"][data-state="done"]')`);
				await until(`document.querySelector('[data-agent="verify"][data-state="running"]')`);
				await until(`(${shown}).includes("Check the goals")`);
				assert.deepEqual(await agents(), ["Code review, done", "Verify, working *"]);
				assert.doesNotMatch(await browser.evaluate<string>(shown), /Read the code/);

				await show("review");
				await until(`(${shown}).includes("Read the code")`);
				assert.doesNotMatch(await browser.evaluate<string>(shown), /Check the goals/);
				// A second press on it takes nothing away.
				await show("review");
				await settle(300);
				assert.deepEqual(await agents(), ["Code review, done *", "Verify, working"]);
				await show("verify");
				pass("goals");
				await until(`document.querySelector('[data-agent="verify"][data-state="done"]')`);
				// Both have ended: what the person picked stays.
				assert.deepEqual(await agents(), ["Code review, done", "Verify, done *"]);
				await until(`(${shown}).includes("Check the goals")`);

				await browser.click('[data-step="plan"]');
				await until(`(${shown}).includes("Plan the work")`);
				assert.deepEqual(await agents(), []);
				pass("fixes");
				assert.deepEqual(browser.errors, []);
			},
			[
				"I looked.",
				`\u0001call bash ${JSON.stringify({ command: "while [ ! -f goals ]; do sleep 0.2; done" })}`,
				"I looked again.",
			],
		),
	);

	it("keeps what it shows when a read fails, says so, and reads again", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, pass, until } = it_;
			await start("one", "Greet by name", STEPS);
			await open("one");
			await until(step("plan", "working"));
			await until(`(${shown}).includes("[ ! -f a ]")`);
			process.env.NEEDS_YOU_DEAF = "1";
			await until(has("Could not read the run just now. Trying again."));
			assert.match(await browser.evaluate<string>(shown), /! -f a /);
			assert.equal(await browser.evaluate(`${step("plan")} !== null`), true);
			delete process.env.NEEDS_YOU_DEAF;
			pass("a");
			await until(step("build", "working"));
			await until(`!(${has("Could not read the run just now.")})`);
		}),
	);

	it("does not read without a pause when a wait ends at once", { timeout: 110_000 }, () =>
		on(async (it_) => {
			const { browser, start, open, until, settle } = it_;
			process.env.NEEDS_YOU_DIED = "1";
			await start("one", "Greet by name", STEPS);
			await open("one");
			await until(step("plan", "working"));
			await settle(4_000);
			const waits = await browser.evaluate<number>(
				`window.sent.filter((frame) => frame.includes('"wait":5000')).length`,
			);
			assert.ok(waits > 0 && waits < 6, `${waits} reads`);
		}),
	);
});
