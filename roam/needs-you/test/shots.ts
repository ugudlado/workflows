// Pictures of the states around a question, wide and on a phone, saved in .tmp/shots, each checked (look.ts). Those of a
// followed run: shots-run.ts. The dark theme: shots-dark.ts.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { WORDS } from "../asks.ts";
import { COLOR, DARK, SHOTS, SIZES, snap, wrong } from "./look.ts";
import { type Patch, PHONE, WIDE, type World, world } from "./page.ts";
import { PLAN, REVIEW } from "./plan.ts";
import { agentQuestion, approvalQuestion, needsQuestion } from "./texts.ts";

const PATCHES: readonly Patch[] = [
	// A chat has the question of this one.
	["extensions/roam/server/run-list.ts", "...(isHeld ? {", '...(isHeld || line.key === "held" ? {'],
	[
		"extensions/roam/server.ts",
		"show: (input, ctx) => readIn(",
		'show: (input, ctx) => input.key === process.env.NEEDS_YOU_AWAY ? Promise.reject(new Error("away")) : readIn(',
	],
];

const press = async ({ browser }: World, name: string) => {
	const found = `[...document.querySelectorAll("button")].find((one) => one.textContent === ${JSON.stringify(name)})`;
	await browser.wait(found);
	await browser.evaluate(`${found}.click()`);
};
const ready = "[data-choice]:not([disabled]), [data-reason]:not([disabled])";

/** Selects the words of one list item of the plan. */
const select = ({ browser }: World, starts: string) =>
	browser.evaluate(
		`(() => { const item = [...document.querySelectorAll("[data-document] li")].find((one) => one.textContent.startsWith(${JSON.stringify(starts)}));
			const range = document.createRange(); range.selectNodeContents(item); getSelection().removeAllRanges(); getSelection().addRange(range); })()`,
	);

it(`draws every state (${COLOR})`, { timeout: 200_000 }, async () => {
	const it_ = await world({ patches: PATCHES, colorScheme: COLOR, allowWarnings: "a read fails on purpose" });
	const { browser, ask, open, run, choice, seen } = it_;
	try {
		await open();
		await seen("No project yet");
		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			await open();
			await seen("No project yet");
			await snap(it_, "nothing", size);
		}
		await browser.size(WIDE);

		const approval = [
			["approve-plan", approvalQuestion(PLAN, REVIEW)],
			["approve-plan", approvalQuestion(PLAN, "The first of two name parameters is now taken.")],
		] as const;
		const stuck = needsQuestion(
			"build",
			"`npm test` fails:\n\n```\n✖ cuts the spaces around the name\n  expected 'Hello, Ada!', got 'Hello,  Ada !'\nexit 1\n```",
			"build",
			["plan", "build"],
		);
		const port = agentQuestion(
			"The service that calls `/hello` sends `userName`, not `name`.\n\n- Read both, and prefer `name`.\n- Read `name` only, and change the caller in its own ticket.\n\nWhich one?",
		);
		await ask("hello", "GET /hello greets a person by name", approval, { busy: true });
		await ask("stuck", "Cut spaces around names in the import", [["build", stuck]], { busy: true });
		await ask("port", "Greet the caller of the billing service", [["plan", port]], { busy: true });
		await ask("login", "Say in the README how to run it", [["ship", WORDS.login]], { busy: true });
		await ask("held", "Rename the health check", approval);

		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			const show = async (key: string) => {
				await open(key);
				await browser.wait(`document.querySelector(${JSON.stringify(ready)})`);
			};
			await open(size === "wide" ? "hello" : undefined);
			await browser.wait('document.querySelectorAll("[data-run]").length === 5');
			if (size === "phone") await snap(it_, "list", size);
			await show("hello");
			await snap(it_, "plan", size);
			await browser.click(choice("approve"));
			await snap(it_, "approve", size);
			await browser.click(choice("changes"));
			await snap(it_, "changes-empty", size);
			await select(it_, "Spaces around");
			await press(it_, "Comment");
			await browser.type("[data-comment]", "Count the 80 characters after the spaces are cut.");
			await snap(it_, "comment", size);
			await press(it_, "Add comment");
			await browser.type("[data-reason]", "Say what two name parameters do.");
			await snap(it_, "changes", size);
			await show("stuck");
			await browser.click(choice("back"));
			await browser.type("[data-reason]", "Trim before the greeting is put together.");
			await snap(it_, "needs-you", size);
			await show("port");
			await browser.type("[data-reason]", "Read both, and prefer name.");
			await snap(it_, "question", size);
			await show("login");
			await snap(it_, "login", size);
			await browser.click(choice("stop"));
			await snap(it_, "stop", size);
			await show("held");
			await snap(it_, "held", size);

			// The page while it loads, a run that is being read, and one that cannot be.
			await browser.evaluate('sessionStorage.setItem("hold", "thermoloop")');
			await open();
			await browser.wait("window.held.length > 0 && document.querySelector('[aria-label=Loading]')");
			await snap(it_, "loading", size);
			await browser.evaluate('sessionStorage.removeItem("hold")');
			await open(size === "wide" ? "hello" : undefined);
			await browser.wait('document.querySelector("[data-run=stuck]")');
			await browser.evaluate(`window.holding = '{"key":"stuck"}'`);
			await browser.click(run("stuck"));
			await browser.wait("window.held.length > 0");
			await snap(it_, "reading", size);
			await browser.evaluate("window.letGo()");
			process.env.NEEDS_YOU_AWAY = "stuck";
			await open("stuck");
			await seen("Could not read this run.");
			await snap(it_, "unread", size);
			delete process.env.NEEDS_YOU_AWAY;
		}

		// Decisions last, since they move the runs on. An answer on its way meets a run that moved on.
		await browser.size(WIDE);
		await open("hello");
		await browser.wait(`document.querySelector(${JSON.stringify(ready)})`);
		await it_.elsewhere("hello", "plan: two names");
		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			const late = size === "wide" ? "held" : "late";
			if (size === "phone") await ask(late, "Show the version on the settings page", approval, { busy: true });
			await open(late);
			await browser.wait(`document.querySelector(${JSON.stringify(ready)})`);
			await browser.click(choice("changes"));
			await browser.type("[data-reason]", "Keep the old path too.");
			await browser.evaluate(`window.holding = '"question":'`);
			await it_.settle(400);
			await browser.click("[data-confirm]");
			await browser.wait("window.held.length > 0");
			await snap(it_, "sending", size);
			if (size === "wide") await it_.elsewhere(late, "plan: keep it");
			await browser.evaluate("window.letGo()");
			if (size === "wide") {
				await seen("This was already answered.");
				await snap(it_, "new-question", size);
				await it_.elsewhere(late, "yes");
			} else await browser.wait('!location.pathname.endsWith("/-/late")');
		}
		await browser.size(PHONE);
		await open("port");
		await browser.wait(`document.querySelector(${JSON.stringify(ready)})`);
		await it_.elsewhere("port", "both");
		await seen("This was answered elsewhere.");
		await snap(it_, "elsewhere", "phone");
		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			const answers = size === "wide" ? "login" : "stuck";
			await open(answers);
			await browser.wait(`document.querySelector(${JSON.stringify(ready)})`);
			await it_.decide(size === "wide" ? "logged-in" : "again");
			// The next one that waits is picked.
			await browser.wait(
				`!location.pathname.endsWith("/-/${answers}") && document.querySelector("[data-document]")`,
			);
			await snap(it_, "answered", size);
		}
		await browser.size(PHONE);
		await open();
		await browser.wait('document.querySelector("[data-run]")');
		await snap(it_, "list-after", "phone");
		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			await it_.page.open("/");
			await seen("Work ·", "body");
			await browser.screenshot(join(SHOTS, `home-${size}${DARK ? "-dark" : ""}.png`));
		}
		assert.deepEqual(wrong, [], `${wrong.length} things to fix:\n${wrong.join("\n")}`);
		assert.deepEqual(browser.errors, []);
	} finally {
		delete process.env.NEEDS_YOU_AWAY;
		await it_.close();
	}
});
