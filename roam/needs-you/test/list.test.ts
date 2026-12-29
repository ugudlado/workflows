// What stands in the list and where (DESIGN-projects.md, criteria 1 to 5 and 16). A full page on a real server.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { world } from "./page.ts";
import { approvalQuestion } from "./texts.ts";
import {
	ASKS,
	asking,
	byProject,
	chatRow,
	FILTER,
	has,
	keysOf,
	need,
	says,
	textOf,
	under,
	write,
} from "./threads-world.ts";

const APPROVAL = [["approve-plan", approvalQuestion("Say hello.", "Sound.")]] as const;
const AGENT = ['phase("build");', 'await agent("Build it.");'];

describe("the list of threads", () => {
	it("has one chat and one task for a project with both, and no chat for a run", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, chat, ask, open, until } = it_;
		try {
			const work = await project("Work");
			const talk = await chat(work, "Talk about it");
			await ask("one", "Greet by name", APPROVAL, { place: work });
			await open();
			await until(has(need('[data-run="one"]')));
			// Flat, each row with its project.
			await until(textOf(need('[data-run="one"]'), "WWork"));
			await until(textOf(need('[data-run="one"]'), "Task · Plan to approve"));
			await until(textOf(`[data-group=recent] ${chatRow(talk)}`, "WWork"));
			await byProject(it_);
			await until(has(under(work, chatRow(talk))));
			assert.deepEqual(await browser.evaluate(keysOf("[data-run], [data-chat]")), ["one", talk]);
			// The run's own question is no chat that asks, and the run stands under its project.
			assert.equal(
				await browser.evaluate(`${has(`[data-place="${work}"] [data-count]`)}.textContent`),
				"1 need you",
			);
			await until(has('[data-choice="approve"]:not([disabled])'));
			// Nor is it an agent of the run that asks.
			assert.equal(await browser.evaluate(textOf("main", "An agent of this run")), false);
			await until(textOf(chatRow(talk), "Chat: "));
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("marks the task whose agent asks, says where to answer, and counts on Home", { timeout: 110_000 }, async () => {
		const it_ = await world({ script: ASKS });
		const { browser, project, ask, start, open, until } = it_;
		try {
			const work = await project("Work");
			const talk = await asking(it_, work, "Which one");
			await ask("waits", "Greet by name", APPROVAL, { place: work });
			await start("busy", "Count the words", AGENT, "task", work);
			await open();
			await until(textOf(need('[data-run="busy"]'), "Asks you"));
			await until(has(need(chatRow(talk))));
			assert.deepEqual(await browser.evaluate(keysOf("[data-group=needs] li button")), ["waits", "busy", talk]);
			// No session of a run shows as a chat.
			assert.deepEqual(await browser.evaluate(keysOf("[data-chat]")), [talk]);

			await browser.click(need('[data-run="busy"]'));
			await says(it_, "An agent of this run asks you something. Answer it in Pi Roam's Inbox.");
			assert.equal(await browser.evaluate(has("[data-choice], [data-reason]")), null);

			await it_.page.open("/");
			await says(it_, "Work · 3 waiting", "body");
			await it_.elsewhere("waits", "yes");
			await says(it_, "Work · 2 waiting", "body");
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("shows four threads of a project and the rest on asking, and keeps a fold", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, chat, open, until } = it_;
		try {
			const zeta = await project("Zeta");
			const alpha = await project("Alpha");
			for (const n of [1, 2, 3, 4, 5, 6]) await chat(alpha, `Chat ${n}`);
			await open();
			await byProject(it_);
			await until(`document.querySelectorAll('[data-place="${alpha}"] [data-chat]').length === 4`);
			const names = `[...document.querySelectorAll("[data-group=project]")].map((one) => one.getAttribute("aria-label"))`;
			assert.deepEqual(await browser.evaluate(names), ["Alpha", "Zeta"]);
			await until(textOf(`[data-place="${zeta}"]`, "No threads yet"));
			// Newest first.
			assert.equal(
				await browser.evaluate(`${has(under(alpha, "[data-chat]"))}.textContent.includes("Chat 6")`),
				true,
			);
			const press = (label: string) =>
				browser.evaluate(
					`[...document.querySelectorAll('[data-place="${alpha}"] button')].find((one) => one.textContent === ${JSON.stringify(label)}).click()`,
				);
			await press("Show 2 more");
			await until(`document.querySelectorAll('[data-place="${alpha}"] [data-chat]').length === 6`);
			await press("Show fewer");
			await until(`document.querySelectorAll('[data-place="${alpha}"] [data-chat]').length === 4`);

			const fold = '[aria-label="Threads of Alpha"]';
			assert.equal(await browser.evaluate(`${has(fold)}.getAttribute("aria-expanded")`), "true");
			await browser.click(fold);
			await until(`!${has(under(alpha, "[data-chat]"))}`);
			await open();
			await until(`${has(fold)}?.getAttribute("aria-expanded") === "false"`);
			assert.equal(await browser.evaluate(has(under(alpha, "[data-chat]"))), null);

			// The project's page lists all of them.
			await browser.evaluate(
				`[...document.querySelectorAll("button")].find((one) => one.textContent === "Alpha").click()`,
			);
			await until(`document.querySelectorAll('[aria-label="New thread: Alpha"] [data-chat]').length === 6`);
			assert.equal(await browser.evaluate(`location.pathname`), `/-/project/${alpha}`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("says what is not there, and works without Thermoloop", { timeout: 110_000 }, async () => {
		const it_ = await world({ without: true });
		const { browser, project, chat, scripted, open, until, page } = it_;
		try {
			await open();
			await says(it_, "No project yet");
			await says(it_, "Thermoloop is not installed, or it is turned off.");
			const work = await project("Work");
			await says(it_, "No threads yet");
			const talk = await chat(work, "Still works", await scripted("Talker", ["Here I am."]));
			await until(has(chatRow(talk)));
			await browser.click(chatRow(talk));
			await write(it_, "Hello");
			await says(it_, "Here I am.");

			await page.open("/-/chat/00000000-0000-7000-8000-000000000000?app=ugudlado.needsyou.home");
			await says(it_, "This chat is gone, or cannot be read.");
			await page.open("/-/project/00000000-0000-7000-8000-000000000000?app=ugudlado.needsyou.home");
			await says(it_, "This project is gone.");

			// Pi Roam's own form for a new project.
			await open();
			await until(has(chatRow(talk)));
			await browser.evaluate(`${has(FILTER)}.click()`);
			const make = `[...document.querySelectorAll("[data-filter-menu] [role=menuitem]")].find((one) => one.textContent === "New project")`;
			await until(`!!${make}`);
			await browser.evaluate(`${make}.click()`);
			await until(`document.querySelector('[role="dialog"]')?.textContent.includes("Make")`);
		} finally {
			await it_.close();
		}
	});

	it("says that chats that ask may be missing when the inbox cannot be read", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, open, until } = it_;
		try {
			await browser.evaluate('sessionStorage.setItem("hold", "request-inbox")');
			await open();
			await until("window.held.length > 0");
			await says(it_, "Pi Roam's Inbox cannot be read now: chats that ask you may be missing.");
		} finally {
			await it_.close();
		}
	});
});
