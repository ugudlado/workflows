// Pictures of a followed run, wide and on a phone, saved in .tmp/shots, each checked (look.ts): working, a host's step, an
// earlier step, sent back, the ways to end, the three groups, and what stands in the way. The dark theme: shots-run-dark.ts.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { it } from "node:test";
import { COLOR, SIZES, snap, wrong } from "./look.ts";
import { gate, memoryGate, type Patch, type World, world } from "./page.ts";
import { PLAN, REVIEW } from "./plan.ts";
import { approvalQuestion } from "./texts.ts";

const PATCHES: readonly Patch[] = [
	[
		"extensions/roam/server.ts",
		"show: (input, ctx) => readIn(input.key, (runs, root) => runs.show(input, root), ctx),",
		// A read that fails, by the run's key; and a conversation that is not there yet, or that is none.
		`show: (input, ctx) => input.key === process.env.NEEDS_YOU_DEAF ? Promise.reject(new Error("away")) : readIn(input.key, (runs, root) => runs.show(input, root), ctx).then((got) => {
			const how = process.env["NEEDS_YOU_" + input.key];
			if (how === undefined) return got;
			return { ...got, steps: got.steps.map(({ conversation, ...step }) => how === "none" || conversation === undefined ? step : { ...step, conversation: how }) };
		}),`,
	],
	// One that waits for its machine.
	[
		"extensions/roam/server/run-list.ts",
		"...(waitsFor === undefined ? {} : { waitsFor }),",
		'...(key === "away" ? { waitsFor: "mac-mini" } : waitsFor === undefined ? {} : { waitsFor }),',
	],
];

/** An agent of the test model, each turn: one command, which hangs while the file `hang` is there, then what it says. */
const TURN = [
	`\u0001call bash ${JSON.stringify({ command: "while [ -f hang ]; do sleep 1; done; echo src/routes/hello.ts test/hello.test.ts" })}`,
	"The route is in `src/routes/hello.ts` and reads nothing from the request. I read `name` from the query, trim it and check its length, and add the four cases to `test/hello.test.ts`.",
];

const SCRIPT = [...TURN, ...TURN];

const agent = (ask: string) => `await agent(${JSON.stringify(ask)});`;
const sh = (command: string) => `await sh(["sh", "-c", ${JSON.stringify(command)}]);`;
const done = (status: string, report: readonly string[]) =>
	`return { status: ${JSON.stringify(status)}, subject: "s", report: ${JSON.stringify(report)} };`;

const press = ({ browser }: World, step: string) => browser.click(`[data-step="${step}"]`);
/** The pointer goes where it shades nothing. */
const rest = ({ browser }: World) => browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });

it(`draws a followed run (${COLOR})`, { timeout: 300_000 }, async () => {
	const it_ = await world({
		patches: PATCHES,
		script: SCRIPT,
		colorScheme: COLOR,
		allowWarnings: "a read fails on purpose",
	});
	const { browser, start, ask, open, pass, until, seen, cwd } = it_;
	const state = (step: string, is: string) =>
		until(`document.querySelector('[data-step="${step}"][data-state="${is}"]')`);
	try {
		await start("work", "GET /hello greets a person by name", [
			'phase("plan");',
			agent("Read the repository and write the plan."),
			'phase("plan-review");',
			agent("Review the plan against the request and the code."),
			'phase("approve-plan");',
			`said.push(await input(${JSON.stringify(approvalQuestion(PLAN, REVIEW))}));`,
			'phase("build");',
			sh("touch hang"),
			agent("Build the plan: every task in its order, with its tests."),
		]);
		await open("work");
		await until('document.querySelector("[data-choice=approve]:not([disabled])")');
		// Two agents at the same time: the review has ended, and the goal check's second turn hangs.
		await start("both", "Answer 400 to a name that is too long", [
			'phase("build");',
			sh("true"),
			'phase("review");',
			"let ended;",
			"const review = new Promise((done) => { ended = done; });",
			'const goals = session({ as: "verify" });',
			'await parallel([() => session({ as: "review" }).ask("Review the committed change against the plan.").then(ended), async () => { await goals.ask("Run the goal check: each criterion by a command."); await review; await sh(["sh", "-c", "touch hang"]); await goals.ask("Again, on the new commit."); }]);',
		]);
		for (let n = 0; n < 200 && !existsSync(`${cwd}/hang`); n++) await it_.settle(100);
		await it_.elsewhere("work", "yes");
		await start("host", "Cut spaces around names in the import", [
			'phase("build");',
			sh("true"),
			'phase("check");',
			sh("git --version"),
			'await sh(["sh", "-c", "echo \'2 tests failed\' >&2; exit 1"], { settle: true });',
			gate("host"),
		]);
		await start("back", "Say in the README how to run it", [
			'phase("plan");',
			sh("true"),
			'phase("build");',
			sh("true"),
			'phase("check");',
			sh("true"),
			'phase("review");',
			sh("true"),
			'phase("build");',
			gate("back"),
		]);
		await start("pr", "Greet the caller of the billing service", [
			'phase("plan");',
			sh("true"),
			'phase("build");',
			sh("true"),
			'phase("check");',
			sh("true"),
			'phase("review");',
			sh("true"),
			'phase("ship");',
			sh("true"),
			done("done", [
				"Draft pull request: https://github.com/octo/hello/pull/12",
				"The change reads `name` from the query, trims it and answers 400 over 80 characters. Each case has a test.",
				"Goal check: 5/5",
			]),
		]);
		await start("short", "Move the settings page to the new layout", [
			'phase("plan");',
			sh("true"),
			'phase("build");',
			sh("true"),
			done("blocked", ["The dependencies do not install: `npm ci` asks for a lock file that is not there."]),
		]);
		await start("stopped", "Rename the health check", [
			'phase("plan");',
			sh("true"),
			'phase("build");',
			gate("stop"),
		]);
		await start("away", "Add dark mode to the sign-in page", ['phase("build");', gate("away")]);
		await start("low", "Limit how often one address may call", [
			'phase("plan");',
			sh("true"),
			'phase("build");',
			memoryGate("build", "low"),
		]);
		await start("setup", "Show the version on the settings page", ['phase("prepare");', gate("setup")]);
		await start("noconv", "Count the words of a note", ['phase("build");', agent("Build it."), gate("noconv")]);
		await start("nope", "Sort the list by name", ['phase("build");', agent("Build it."), gate("nope")]);
		await ask("asks", "Keep the old address of the API", [["approve-plan", approvalQuestion(PLAN, REVIEW)]]);
		await it_.runs((runs, ctx) => runs.stop({ key: "stopped" }, ctx));

		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			if (size === "phone") {
				await open();
				await until('document.querySelector("[data-group=rest] [data-run=pr]")');
				await rest(it_);
				await snap(it_, "groups", size);
			}

			await open("work");
			await state("build", "working");
			await seen("Running", "[data-view]");
			await rest(it_);
			await snap(it_, "working", size);
			await press(it_, "plan");
			await seen("I read", "[data-view]");
			await rest(it_);
			await snap(it_, "earlier", size);
			await press(it_, "approve-plan");
			await seen("Answer:", "[data-view]");
			await rest(it_);
			await snap(it_, "answer", size);

			await open("both");
			await until(`document.querySelector('[data-agent="verify"][data-state="running"]')`);
			await seen("goal check", "[data-view]");
			await rest(it_);
			await snap(it_, "two-agents", size);

			await open("host");
			await seen("2 tests failed", "[data-view]");
			await rest(it_);
			await snap(it_, "commands", size);
			await open("back");
			await state("check", "todo");
			await seen("back", "[data-view]");
			await rest(it_);
			await snap(it_, "sent-back", size);
			process.env.NEEDS_YOU_DEAF = "back";
			await seen("Could not read the run just now.");
			await rest(it_);
			await snap(it_, "read-failed", size);
			delete process.env.NEEDS_YOU_DEAF;

			await open("pr");
			await seen("Open the draft pull request");
			await rest(it_);
			await snap(it_, "ended-pr", size);
			await open("short");
			await seen("Blocked", "[data-result]");
			await rest(it_);
			await snap(it_, "ended-short", size);
			await open("stopped");
			await seen("Stopped", "[data-result]");
			await rest(it_);
			await snap(it_, "stopped", size);

			await open("away");
			await seen("Waits for mac-mini.");
			await rest(it_);
			await snap(it_, "waits-for", size);
			await open("low");
			await state("build", "paused");
			await seen("Waits for free memory.", "[data-view]");
			await rest(it_);
			await snap(it_, "waits-for-memory", size);
			await open("setup");
			await seen("Setting up", "[data-view]");
			await rest(it_);
			await snap(it_, "setting-up", size);
			process.env.NEEDS_YOU_noconv = "none";
			await open("noconv");
			await seen("The agent has not started its conversation yet.");
			await rest(it_);
			await snap(it_, "no-conversation", size);
			process.env.NEEDS_YOU_nope = "999999";
			await open("nope");
			await until('document.querySelector("[data-view]")?.textContent.length > 0');
			await it_.settle(3_000);
			await rest(it_);
			await snap(it_, "bad-conversation", size);
			await open("never");
			await seen("This run is gone.");
			await rest(it_);
			await snap(it_, "gone", size);

			await browser.evaluate(`sessionStorage.setItem("hold", '"wait":1')`);
			await open("pr");
			await seen("Reading the run");
			await rest(it_);
			await snap(it_, "reading-run", size);
			await browser.evaluate('sessionStorage.removeItem("hold")');
		}
		assert.deepEqual(wrong, [], `${wrong.length} things to fix:\n${wrong.join("\n")}`);
	} finally {
		delete process.env.NEEDS_YOU_DEAF;
		for (const name of ["host", "back", "stop", "away", "low", "setup", "noconv", "nope"]) pass(name);
		await import("node:fs").then(({ rmSync }) => rmSync(`${cwd}/hang`, { force: true }));
		await it_.close();
	}
});
