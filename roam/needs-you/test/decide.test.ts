// A person decides on the page, and the run's script gets the right words. A full page: the whole app, a real server, real
// runs, and the choices pressed as a person presses them.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WORDS } from "../asks.ts";
import { MOD, type Patch, world } from "./page.ts";
import { agentQuestion, approvalQuestion, needsQuestion } from "./texts.ts";

const PLAN = "## In short\n\nSay hello by name.\n\n## Tasks\n\n1. Add the route.";
const APPROVAL = ["approve-plan", approvalQuestion(PLAN, "Sound.")] as const;
/** As if a chat held the question of the run `held`. */
const HELD: Patch = ["extensions/roam/server/run-list.ts", "...(isHeld ? {", '...(isHeld || line.key === "held" ? {'];

describe("a decision on the page", () => {
	it("sends yes, plan: with the reason, and stop; a number only picks", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, ask, open, choice, decide, press, settle } = it_;
		try {
			await ask("one", "Greet by name", [APPROVAL]);
			await ask("two", "Count words", [APPROVAL]);
			await ask("three", "Dark mode", [APPROVAL]);
			await open();
			await browser.wait('document.querySelector("[data-run=one][aria-current]")');
			await browser.wait('document.querySelector("[data-document] h2")?.textContent === "In short"');
			assert.match(await browser.text("main"), /Review of this plan: Sound\./);

			// A number only picks: the run still asks.
			await press("1", "Digit1");
			await browser.wait(`document.querySelector('[data-choice="approve"][aria-pressed="true"]')`);
			await settle();
			assert.equal((await it_.view("one")).question?.id, 1);
			assert.match(await browser.text("main"), /Approve plan: The agents build from this plan/);
			await press("Enter");
			assert.deepEqual(await it_.said("one"), ["yes"]);

			// The next one is picked by itself; the answered one has left what needs you.
			await browser.wait('document.querySelector("[data-run=two][aria-current]")');
			await browser.wait('document.querySelector("[data-group=rest] [data-run=one]")');
			assert.deepEqual(
				await browser.evaluate(
					"[...document.querySelectorAll('[data-group=needs] [data-run]')].map((one) => one.dataset.run)",
				),
				["two", "three"],
			);
			await browser.wait(`document.querySelector('${choice("changes")}:not([disabled])')`);
			await decide("changes", "yes");
			assert.deepEqual(await it_.said("two"), ["plan: yes"]);

			await browser.wait('document.querySelector("[data-run=three][aria-current]")');
			await browser.wait(`document.querySelector('${choice("stop")}:not([disabled])')`);
			await decide("stop");
			assert.deepEqual(await it_.said("three"), ["stop"]);
			// With none left that needs you, the page stays on the run and shows how it ended.
			await browser.wait('document.querySelector("[data-result]")');
			assert.equal(
				await browser.evaluate("document.querySelector('[data-run=three][aria-current]') !== null"),
				true,
			);
			assert.equal(await browser.evaluate("document.querySelector('[data-group=needs]')"), null);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it(
		"needs a reason for changes, and never confirms by a held key or a double click",
		{ timeout: 110_000 },
		async () => {
			const it_ = await world();
			const { browser, ask, open, choice, press, settle } = it_;
			try {
				await ask("one", "Greet by name", [APPROVAL]);
				await open("one");
				await browser.wait(`document.querySelector('${choice("approve")}:not([disabled])')`);

				// A double click on a choice picks it and no more; a press in the double click's time is none.
				const box = await browser.box(choice("approve"));
				const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, button: "left" };
				for (const clickCount of [1, 2])
					for (const type of ["mousePressed", "mouseReleased"])
						await browser.call("Input.dispatchMouseEvent", { type, ...at, clickCount, buttons: 1 });
				await browser.evaluate('document.querySelector("[data-confirm]").click()');
				await settle(1_000);
				assert.equal((await it_.view("one")).question?.id, 1);

				// A key held down: its repeats do nothing, on the page and on the confirm.
				await press("Escape");
				await browser.evaluate("document.activeElement.blur()");
				await press("1", "Digit1");
				await browser.wait("document.querySelector('[data-confirm]')");
				await press("Enter", "Enter", { repeat: true });
				await browser.evaluate('document.querySelector("[data-confirm]").focus()');
				await press("Enter", "Enter", { repeat: true });
				await settle(1_000);
				assert.equal((await it_.view("one")).question?.id, 1);

				await press("Escape");
				await browser.wait("!document.querySelector('[data-confirm]')");

				// R picks what needs words and writes there; with none, the confirm is shut.
				await browser.evaluate("document.activeElement.blur()");
				await press("r", "KeyR");
				await browser.wait('document.activeElement?.matches("[data-reason]")');
				await browser.wait('document.querySelector("[data-confirm]").disabled');
				await press("Enter", "Enter", MOD);
				await settle(500);
				assert.equal((await it_.view("one")).question?.id, 1);
				await browser.call("Input.insertText", { text: "Too big." });
				await browser.wait('!document.querySelector("[data-confirm]").disabled');
				// Held down, the same keys do nothing.
				await press("Enter", "Enter", { ...MOD, repeat: true });
				await settle(1_000);
				assert.equal((await it_.view("one")).question?.id, 1);
				await press("Enter", "Enter", MOD);
				assert.deepEqual(await it_.said("one"), ["plan: Too big."]);
				assert.deepEqual(browser.errors, []);
			} finally {
				await it_.close();
			}
		},
	);

	it("asks the other questions of task without ever an Approve", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, ask, open, choice, decide } = it_;
		try {
			await ask("stuck", "Fix the tests", [
				["build", needsQuestion("build", "`npm test` fails.", "build", ["plan", "build"])],
			]);
			await ask("again", "Fix the lint", [["check", needsQuestion("check", "lint fails.", "build", ["plan"])]]);
			await ask("login", "Push it", [["ship", WORDS.login]]);
			await ask("asked", "Pick a port", [["plan", agentQuestion("Which **port** should it use?")]]);
			await ask("other", "Something else", [["build", approvalQuestion(PLAN, "Sound.")]]);
			const answer = async (key: string, ids: readonly string[], act: () => Promise<unknown>) => {
				await browser.click(it_.run(key));
				await browser.wait(`document.querySelector("${it_.run(key).replaceAll('"', "'")}[aria-current]")`);
				await browser.wait(
					"document.querySelector('[data-document]') && document.querySelector('[data-reason], [data-choice]:not([disabled])')",
				);
				assert.deepEqual(
					await browser.evaluate(
						"[...document.querySelectorAll('[data-choice]')].map((one) => one.dataset.choice)",
					),
					ids,
				);
				assert.equal(
					await browser.evaluate('document.querySelector("main").textContent.includes("Approve plan")'),
					false,
				);
				await act();
				return it_.said(key);
			};
			await open();
			assert.deepEqual(
				await answer("stuck", ["again", "back", "stop"], async () => {
					await browser.click(choice("back"));
					await browser.evaluate(
						`[...document.querySelectorAll('[aria-label="Send to"] button')].find((one) => one.textContent === 'plan').click()`,
					);
					await browser.type("[data-reason]", "go");
					await it_.settle(400);
					await browser.click("[data-confirm]:not([disabled])");
				}),
				["plan: go"],
			);
			assert.deepEqual(await answer("again", ["again", "back", "stop"], () => decide("again")), ["again"]);
			assert.deepEqual(await answer("login", ["logged-in", "stop"], () => decide("logged-in")), ["go"]);
			assert.deepEqual(
				await answer("asked", ["send", "stop"], async () => {
					await browser.type("[data-reason]", "8080");
					await browser.click("[data-confirm]:not([disabled])");
				}),
				["8080"],
			);
			// Not recognised: the text field alone.
			assert.deepEqual(
				await answer("other", [], async () => {
					await browser.type("[data-reason]", "keep going");
					await browser.click("[data-confirm]:not([disabled])");
				}),
				["keep going"],
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("lists the oldest first, a chat's question last, and that one can be decided", { timeout: 110_000 }, async () => {
		const it_ = await world({ patches: [HELD] });
		const { browser, ask, open, choice, decide, seen } = it_;
		try {
			await ask("held", "Rename the check", [APPROVAL]);
			await ask("one", "Greet by name", [APPROVAL]);
			await ask("two", "Count words", [APPROVAL]);
			await open();
			await seen("3 waiting");
			assert.deepEqual(
				await browser.evaluate("[...document.querySelectorAll('[data-run]')].map((one) => one.dataset.run)"),
				["one", "two", "held"],
			);
			await seen("Its chat has the question", '[data-run="held"]');
			await browser.click(it_.run("held"));
			await browser.wait(`document.querySelector('${choice("approve")}:not([disabled])')`);
			await decide("approve");
			assert.deepEqual(await it_.said("held"), ["yes"]);
		} finally {
			await it_.close();
		}
	});
});
