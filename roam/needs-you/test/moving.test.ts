// Moving about the list (DESIGN-projects.md, criteria 13 to 15): the keys, the addresses, and a phone. A full page.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PHONE, world } from "./page.ts";
import { approvalQuestion } from "./texts.ts";
import { byProject, chatRow, has, says, textOf } from "./threads-world.ts";

const APPROVAL = [["approve-plan", approvalQuestion("Say hello.", "Sound.")]] as const;
const DONE = ['await sh(["true"]);'];

describe("moving about", () => {
	it("goes through the list as shown with J and K, and N opens New thread", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, chat, ask, start, open, until, press } = it_;
		const at = (path: string) => until(`location.pathname === ${JSON.stringify(path)}`);
		try {
			const alpha = await project("Alpha");
			const zeta = await project("Zeta");
			await start("zed", "In Zeta", DONE, "task", zeta);
			await start("done", "In Alpha", DONE, "task", alpha);
			await ask("one", "Greet by name", APPROVAL, { place: alpha });
			const talk = await chat(alpha, "Talk");
			await open();
			await at("/-/one");
			await byProject(it_);
			await until(has(chatRow(talk)));
			// A held key moves nothing: a chat that it passed would be marked read.
			await press("j", "KeyJ", { repeat: true });
			await it_.settle(500);
			assert.equal(await browser.evaluate("location.pathname"), "/-/one");
			await press("j", "KeyJ");
			await at(`/-/chat/${talk}`);
			await until(has("[data-composer-field]"));
			await browser.evaluate("document.activeElement?.blur()");
			await press("j", "KeyJ");
			await at("/-/done");
			await press("j", "KeyJ");
			await at("/-/zed");
			await press("k", "KeyK");
			await at("/-/done");

			// A folded project's threads are passed over.
			await browser.click('[aria-label="Threads of Alpha"]');
			await press("k", "KeyK");
			await at("/-/one");
			await press("j", "KeyJ");
			await at("/-/zed");

			// N is New thread in the project of the open thread, and a letter in a field.
			await press("n", "KeyN");
			await at(`/-/project/${zeta}`);
			await browser.click('[data-run="one"]');
			await until(has('[data-choice="approve"]:not([disabled])'));
			await press("n", "KeyN");
			await at(`/-/project/${alpha}`);
			await browser.click('[data-run="one"]');
			await until(has('[data-choice="changes"]:not([disabled])'));
			await browser.click('[data-choice="changes"]');
			await until('document.activeElement?.matches("[data-reason]")');
			await press("n", "KeyN");
			await until('document.querySelector("[data-reason]").value === "n"');
			assert.equal(await browser.evaluate("location.pathname"), "/-/one");
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("opens old addresses, also of a run whose key is chat or project", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, chat, ask, open, until } = it_;
		try {
			const work = await project("Work");
			const talk = await chat(work, "Talk");
			await ask("chat", "Named chat", APPROVAL);
			await ask("project", "Named project", APPROVAL);
			for (const [key, title] of [
				["chat", "Named chat"],
				["project", "Named project"],
			] as const) {
				await open(key);
				await until(has(`[aria-label="Run: ${title}"]`));
			}
			await open(`chat/${talk}`);
			await until(has('[aria-label="Chat: Talk"] [data-composer-field]'));
			await until(has(`${chatRow(talk)}[aria-current]`));
			await open(`project/${work}`);
			await until(has('[aria-label="New thread: Work"]'));
			await says(it_, "Talk", '[aria-label="New thread: Work"]');
			assert.equal(await browser.evaluate(textOf("main", "gone")), false);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("takes turns on a phone, and nothing scrolls sideways", { timeout: 110_000 }, async () => {
		const it_ = await world({ viewport: PHONE });
		const { browser, project, chat, open, until } = it_;
		try {
			const work = await project("A project with a long name that does not fit a phone at all");
			const talk = await chat(work, "A chat with a long title, ".repeat(4));
			const sideways = "document.documentElement.scrollWidth > innerWidth";
			const size = (selector: string) =>
				browser.evaluate<number>(
					`Math.min(...["height", "width"].map((side) => document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()[side]))`,
				);
			await open();
			await until(has(chatRow(talk)));
			assert.equal(await browser.evaluate(sideways), false);
			await browser.click(chatRow(talk));
			await until(has('[aria-label="Back to the list"]'));
			await until(has("[data-composer-field]"));
			assert.equal(await browser.evaluate(has("[data-chat]")), null);
			assert.ok((await size('[aria-label="Back to the list"]')) >= 44);
			assert.equal(await browser.evaluate(sideways), false);
			await browser.click('[aria-label="Back to the list"]');
			await until(has(chatRow(talk)));
			assert.ok((await size('[aria-label="New thread"]')) >= 44);
			assert.ok((await size('[aria-label="Filter and group"]')) >= 44);
			await browser.click('[aria-label="New thread"]');
			await until(has('[aria-label^="Project:"]'));
			assert.equal(await browser.evaluate(sideways), false);
			await browser.click('[aria-label="Back to the list"]');
			await until(has(chatRow(talk)));
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});
});
