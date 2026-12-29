// Pictures of the list (flat, its menu, filtered, grouped, searched), an open chat, a chat that asks, New thread in a
// project and without one, a run that failed and the empty page, wide and on a phone, each checked (look.ts). The dark
// theme: shots-threads-dark.ts.
import assert from "node:assert/strict";
import { it } from "node:test";
import { COLOR, SIZES, snap, wrong } from "./look.ts";
import { gate, WIDE, world } from "./page.ts";
import { PLAN, REVIEW } from "./plan.ts";
import { form, KNOWS_FAUX, piFolder, STANDARD_ON_FAUX, taskIn } from "./task-world.ts";
import { approvalQuestion } from "./texts.ts";
import { asking, byProject, chatRow, choose, FILTER, has, need, unreadChat, write } from "./threads-world.ts";

it(`draws the threads (${COLOR})`, { timeout: 300_000 }, async () => {
	const it_ = await world({ colorScheme: COLOR, product: [KNOWS_FAUX, STANDARD_ON_FAUX] });
	const { browser, pi, project, chat, scripted, ask, start, open, until, seen, page } = it_;
	try {
		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			await open();
			await seen("No project yet");
			await snap(it_, "no-project", size);
		}
		await browser.size(WIDE);
		taskIn(it_);
		const sandbox = await project("cyrus-sandbox-app");
		const kittu = await project("kittu");
		await project("agent-skills");
		const talk = await chat(
			sandbox,
			"Which tests cover GET /health?",
			await scripted("Health", ["Two tests cover it."]),
		);
		await page.open(`/-/chat/${talk}?app=ugudlado.needsyou.home`);
		await write(it_, "Which tests cover GET /health, and what do they check?");
		await seen("Two tests cover it.");
		await unreadChat(it_, sandbox, "What does an unknown path answer?");
		await start("done", "GET /hello greets a person by name", ['await sh(["true"]);'], "task", sandbox);
		await start("work", "Answer HEAD requests like GET", ['phase("build");', gate("work")], "task", sandbox);
		await ask("echo", "GET /echo sends back a text", [["approve-plan", approvalQuestion(PLAN, REVIEW)]], {
			place: sandbox,
		});
		const asks = await asking(it_, kittu, "Where is a project's branch rule read?");
		await chat(pi, "How full is this machine's disk?");
		await start("broke", "Sort the list of releases", ['throw new Error("The build step failed.");'], "task", kittu);
		const { openNew, write: writeTask, click } = form(it_);
		const thread = '[aria-label^="New thread:"]';

		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			await open();
			// The grouping and the filter are kept on the device: each size begins flat.
			await choose(it_, "None, with a project tag", "All projects");
			await until(has(need(chatRow(asks))));
			await until(has('[data-run="work"]'));
			await snap(it_, "flat", size);
			await browser.evaluate(`${has(FILTER)}.click()`);
			await until(has("[data-filter-menu]"));
			await snap(it_, "menu", size);
			await open();
			await choose(it_, "Kkittu");
			await until('document.body.textContent.includes("you in other projects")');
			await snap(it_, "filtered", size);
			await choose(it_, "All projects");
			await byProject(it_);
			await until(has(`[data-place="${kittu}"]`));
			await snap(it_, "grouped", size);
			await choose(it_, "None, with a project tag");
			await browser.type('[aria-label="Search threads"]', "get");
			await until(has("[data-group=found]"));
			await snap(it_, "search", size);

			await page.open(`/-/chat/${talk}?app=ugudlado.needsyou.home`);
			await seen("Two tests cover it.");
			await snap(it_, "chat", size);
			await page.open(`/-/chat/${asks}?app=ugudlado.needsyou.home`);
			await seen("Which colour?");
			await snap(it_, "chat-asks", size);

			await openNew(sandbox);
			await writeTask("GET /health also says how long the server has been up.");
			await until(has(`${thread} form button[type=submit]:not([disabled])`));
			await snap(it_, "new-task", size);
			await click("Change");
			await until('document.querySelectorAll("[data-pick]").length === 3');
			await snap(it_, "new-task-models", size);
			await browser.evaluate(
				`[...document.querySelectorAll('${thread} button')].find((one) => one.textContent.startsWith("Chat")).click()`,
			);
			await until(has(`${thread} [data-composer-field]`));
			await snap(it_, "new-chat", size);

			await page.open("/-/broke?app=ugudlado.needsyou.home");
			await seen("Start again");
			await snap(it_, "failed", size);
		}
		await piFolder(it_, kittu);
		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			await openNew(pi);
			await seen("It works in a folder of its own on this machine.");
			await snap(it_, "new-no-project", size);
		}
		assert.deepEqual(wrong, [], `${wrong.length} things to fix:\n${wrong.join("\n")}`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await it_.close();
	}
});

it(`draws a standard model that is not on offer (${COLOR})`, { timeout: 200_000 }, async () => {
	const it_ = await world({ colorScheme: COLOR, product: [KNOWS_FAUX] });
	const { browser, project, seen } = it_;
	try {
		taskIn(it_);
		const work = await project("kittu");
		for (const [size, viewport] of Object.entries(SIZES)) {
			await browser.size(viewport);
			await form(it_).openNew(work);
			await seen("is not on offer here");
			await snap(it_, "new-no-model", size);
		}
		assert.deepEqual(wrong, [], `${wrong.length} things to fix:\n${wrong.join("\n")}`);
	} finally {
		await it_.close();
	}
});
