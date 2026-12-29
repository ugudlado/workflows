// Words selected in the plan become a comment, and go along with "Request changes". A full page: a real selection by the
// mouse, and the run's script gets what was sent.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type World, world } from "./page.ts";
import { approvalQuestion } from "./texts.ts";

const PLAN = "## In short\n\nSay hello by name.\n\nAsk for no name twice.";

/** Selects a line of the plan as a mouse does, from its start to its end. */
async function select({ browser }: World, text: string) {
	const box = await browser.evaluate<{ x: number; y: number; to: number }>(
		`(() => { const line = [...document.querySelectorAll("[data-document] p")].find((one) => one.textContent === ${JSON.stringify(text)});
			const range = document.createRange(); range.selectNodeContents(line); const r = range.getBoundingClientRect();
			return { x: r.left + 1, y: r.top + r.height / 2, to: r.right - 1 }; })()`,
	);
	const mouse = (type: string, x: number) =>
		browser.call("Input.dispatchMouseEvent", { type, x, y: box.y, button: "left", buttons: 1, clickCount: 1 });
	await mouse("mousePressed", box.x);
	await mouse("mouseMoved", (box.x + box.to) / 2);
	await mouse("mouseMoved", box.to);
	await mouse("mouseReleased", box.to);
}

const button = (name: string) =>
	`[...document.querySelectorAll('button')].find((one) => one.textContent === '${name}')`;

describe("comments on the plan", () => {
	it("are listed, can be removed, and reach the script as quotes with the reason", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, ask, open, seen } = it_;
		try {
			await ask("one", "Greet by name", [["approve-plan", approvalQuestion(PLAN, "Sound.")]]);
			await open("one");
			await seen("Say hello by name.");
			await browser.wait("document.querySelector('[data-choice=approve]:not([disabled])')");
			const comment = async (line: string, words: string) => {
				await select(it_, line);
				await browser.wait(button("Comment"));
				await browser.evaluate(`${button("Comment")}.click()`);
				await browser.type("[data-comment]", words);
				await browser.evaluate(`${button("Add comment")}.click()`);
				await browser.wait("!document.querySelector('[data-comment]')");
			};
			await comment("Ask for no name twice.", "Drop this.");
			await comment("Say hello by name.", "Greet everyone.");
			await browser.wait("document.querySelectorAll('[aria-label=\"Your comments\"] li').length === 2");
			await browser.click('[aria-label="Remove comment"]');
			await browser.wait("document.querySelectorAll('[aria-label=\"Your comments\"] li').length === 1");

			// Approve does not take them, and says so.
			await browser.click("[data-choice=approve]");
			await seen("Your comments are not sent.");
			// They are reason enough.
			await it_.decide("changes");
			assert.deepEqual(await it_.said("one"), ["plan: > Say hello by name.\nGreet everyone."]);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});
});
