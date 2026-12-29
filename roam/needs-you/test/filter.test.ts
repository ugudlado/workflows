// The list's filter, search and grouping (DESIGN-projects.md, criteria 11 and 24 to 27). A full page on a real server.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { world } from "./page.ts";
import { approvalQuestion } from "./texts.ts";
import { byProject, chatRow, choose, FILTER, has, keysOf, need, textOf } from "./threads-world.ts";

const APPROVAL = [["approve-plan", approvalQuestion("Say hello.", "Sound.")]] as const;
const DONE = ['await sh(["true"]);'];
const SEARCH = '[aria-label="Search threads"]';
const ELSEWHERE = `[...document.querySelectorAll("button")].find((one) => one.textContent.endsWith("you in other projects"))`;
const ROWS = keysOf("[data-run], [data-chat]");
const READY = has('[data-choice="approve"]:not([disabled])');

describe("the list's filter and search", () => {
	it("narrows to projects, says what needs you elsewhere, and is kept", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, pi, chat, start, ask, open, until } = it_;
		const rows = async (expected: readonly string[]) => {
			await until(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(expected))}`);
		};
		try {
			const work = await project("Work");
			const other = await project("Other");
			const loose = await chat(pi, "Loose");
			await start("two", "In Other", DONE, "task", other);
			await ask("one", "Greet by name", APPROVAL, { place: work });
			await open();
			await rows(["one", "two", loose]);
			await until(textOf(chatRow(loose), "No project"));

			// A pick keeps the menu open, so that several can be picked.
			await browser.evaluate(`${has(FILTER)}.click()`);
			const item = (text: string) =>
				`[...document.querySelectorAll("[data-filter-menu] [role^=menuitem]")].find((one) => one.textContent === ${JSON.stringify(text)})`;
			await until(`!!${item("OOther")}`);
			await browser.evaluate(`${item("OOther")}.click()`);
			await until(`${item("OOther")}?.getAttribute("aria-checked") === "true"`);
			await it_.settle(500);
			assert.equal(await browser.evaluate(`!!${has("[data-filter-menu]")}`), true);
			await choose(it_, "–No project");
			await rows(["two", loose]);
			await until(textOf('[aria-label="Filter: Other, No project. Show all projects"]', "Other, No project"));
			await until(`${ELSEWHERE}?.textContent === "1 more needs you in other projects"`);
			// The count does not know the filter.
			assert.equal(await browser.evaluate(textOf("main", "1 waiting")), true);

			await open();
			await rows(["two", loose]);
			await browser.evaluate(`${ELSEWHERE}.click()`);
			await rows(["one", "two", loose]);

			await choose(it_, "OOther");
			await rows(["two"]);
			await browser.click('[aria-label="Filter: Other. Show all projects"]');
			await rows(["one", "two", loose]);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("searches all threads as one list, folded ones too, and forgets the words", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, chat, open, until, press } = it_;
		try {
			const work = await project("Work");
			const apple = await chat(work, "Apple pie");
			const pear = await chat(work, "Pear tart");
			await open();
			await byProject(it_);
			await browser.click('[aria-label="Threads of Work"]');
			await until(`!${has(chatRow(apple))}`);
			await browser.type(SEARCH, "APPLE");
			await until(has(`[data-group=found] ${chatRow(apple)}`));
			assert.deepEqual(await browser.evaluate(ROWS), [apple]);
			// The project is said on the row, as in the flat list.
			await until(textOf(chatRow(apple), "WWork"));
			await browser.type(SEARCH, "zzz");
			await until(textOf("main", "No thread has these words in its title."));
			await press("Escape");
			await until(`${has(SEARCH)}.value === ""`);
			await until(has('[aria-label="Threads of Work"][aria-expanded="false"]'));
			await browser.type(SEARCH, "pear");
			await until(has(chatRow(pear)));
			await open();
			await until(has('[aria-label="Threads of Work"]'));
			assert.equal(await browser.evaluate(`${has(SEARCH)}.value`), "");
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it(
		"goes by J and K through what it lists, and still opens a hidden task that waits",
		{
			timeout: 110_000,
		},
		async () => {
			const it_ = await world();
			const { browser, project, chat, ask, open, until, press } = it_;
			const at = (path: string) => until(`location.pathname === ${JSON.stringify(path)}`);
			try {
				const work = await project("Work");
				const other = await project("Other");
				const older = await chat(other, "Older");
				const newer = await chat(other, "Newer");
				await ask("one", "Greet by name", APPROVAL, { place: work });
				await ask("three", "Count words", APPROVAL, { place: work });
				await open();
				await choose(it_, "OOther");
				// The first task opens though the filter leaves it out.
				await open();
				await at("/-/one");
				await until(READY);
				assert.deepEqual(await browser.evaluate(ROWS), [newer, older]);
				// The next one after an answer too.
				await it_.decide("approve");
				await at("/-/three");
				assert.equal(await browser.evaluate(has(need('[data-run="three"]'))), null);
				await until(has(chatRow(newer)));
				// From a thread that is not listed, J goes to the first row and K to the last.
				await press("j", "KeyJ");
				await at(`/-/chat/${newer}`);
				await until(has("[data-composer-field]"));
				await browser.evaluate("document.activeElement?.blur()");
				await press("j", "KeyJ");
				await at(`/-/chat/${older}`);
				await open("three");
				await until(has(chatRow(older)));
				await until(READY);
				await press("k", "KeyK");
				await at(`/-/chat/${older}`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await it_.close();
			}
		},
	);

	it("takes no key that decides or moves from its menu or its search", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, ask, chat, open, until, press, settle, view } = it_;
		const keys = async () => {
			for (const [key, code] of [
				["1", "Digit1"],
				["r", "KeyR"],
				["Enter", "Enter"],
				["j", "KeyJ"],
				["n", "KeyN"],
			])
				await press(key!, code);
			await settle(500);
			assert.equal(await browser.evaluate("location.pathname"), "/-/one");
			assert.equal(await browser.evaluate(has("[data-confirm]")), null);
			assert.equal((await view("one")).question?.id, 1);
		};
		try {
			const work = await project("Work");
			await chat(work, "Talk");
			await ask("one", "Greet by name", APPROVAL, { place: work });
			await open("one");
			await until(READY);
			await browser.evaluate(`${has(SEARCH)}.focus()`);
			await keys();
			assert.equal(await browser.evaluate(`${has(SEARCH)}.value`), "1rjn");
			await press("Escape");
			await until(`${has(SEARCH)}.value === ""`);
			await browser.evaluate(`${has(FILTER)}.click()`);
			await until(has("[data-filter-menu]"));
			await settle(300);
			await keys();
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});
});
