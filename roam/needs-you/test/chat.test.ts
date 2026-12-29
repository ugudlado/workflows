// A chat in the list and open (DESIGN-projects.md, criteria 7, 10 and 11): reading it here reads it everywhere, it
// never opens by itself, and no key answers a run from it. A full page on a real server.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, Workspace } from "@earendil-works/pi-roam/v1";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { MOD, type World, world } from "./page.ts";
import { approvalQuestion } from "./texts.ts";
import { asking, chatRow, has, need, says, textOf, unreadChat } from "./threads-world.ts";

const APPROVAL = [["approve-plan", approvalQuestion("Say hello.", "Sound.")]] as const;
const READY = has('[data-choice="approve"]:not([disabled])');

/** The read mark of a chat and when it last answered, as the coding app reads them. */
async function readOf({ server }: World, place: string, session: string) {
	const link = await server.client(await owner(server, context), context);
	return link.root(async (ctx) => {
		const hold = await ctx.get(Workspace, { workspace: place as never });
		const found = await until(hold.children, ({ rows }) => rows.some((one) => one.workspace === session), ctx);
		const { presence } = found.rows.find((one) => one.workspace === session)!;
		assert.ok(presence.kind === "present");
		return { marks: presence.marks, answeredAt: presence.summary?.answeredAt as number };
	}, context);
}

/** Every key that decides, pressed with focus on nothing. */
async function everyKey({ browser, press, settle }: World) {
	await browser.evaluate("document.activeElement?.blur()");
	await press("1", "Digit1");
	await press("Enter");
	await press("r", "KeyR");
	await press("Enter", "Enter", MOD);
	await settle(1_000);
}

describe("a chat", () => {
	it(
		"never opens by itself, and after a decision the next task opens, not the chat",
		{ timeout: 110_000 },
		async () => {
			const it_ = await world();
			const { browser, pi, project, ask, open, until, settle, decide } = it_;
			try {
				const work = await project("Work");
				const unread = await unreadChat(it_, work, "Unread");
				const asks = await asking(it_, pi, "Asks");
				await open();
				await until(has(need(chatRow(asks))));
				await settle(2_000);
				await says(it_, "Pick a thread to read it.");
				assert.equal(await browser.evaluate("document.querySelector('[aria-current]')"), null);
				assert.equal(await browser.evaluate(textOf(chatRow(unread), "New answer")), true);

				await ask("one", "Greet by name", APPROVAL, { place: work });
				await ask("two", "Count words", APPROVAL, { place: work });
				await open();
				await until(has('[data-run="one"][aria-current]'));
				await until(READY);
				await decide("approve");
				await until(has('[data-run="two"][aria-current]'));
				await until(READY);
				await decide("approve");
				// The chat that asks still needs you, and is not opened.
				await until(has("[data-result]"));
				assert.equal(await browser.evaluate("location.pathname"), "/-/two");
				await until(has(need(chatRow(asks))));
				assert.deepEqual(browser.errors, []);
			} finally {
				await it_.close();
			}
		},
	);

	it("is Pi Roam's own, and what is read here is read", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, open, until } = it_;
		try {
			const work = await project("Work");
			const session = await unreadChat(it_, work, "Talk");
			const before = await readOf(it_, work, session);
			assert.ok(Object.values(before.marks).every((at) => (at as number) < before.answeredAt));
			await browser.click(chatRow(session));
			await says(it_, "Second answer.");
			assert.equal(await browser.evaluate(`${has("[data-composer-field]")} !== null`), true);
			await until(`!(${textOf(chatRow(session), "New answer")})`);
			const after = await readOf(it_, work, session);
			assert.ok(Object.values(after.marks).some((at) => (at as number) >= after.answeredAt));
			await open();
			await until(has(chatRow(session)));
			assert.equal(await browser.evaluate(textOf(chatRow(session), "New answer")), false);
		} finally {
			await it_.close();
		}
	});

	it("and a project's page take no key that decides while a task waits", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, project, chat, ask, open, until, press, view } = it_;
		try {
			const work = await project("Work");
			const talk = await chat(work, "Talk");
			await ask("one", "Greet by name", APPROVAL, { place: work });
			await open();
			await until(READY);
			// A pick is armed at the task, then the person goes on.
			await press("1", "Digit1");
			await until(has('[data-choice="approve"][aria-pressed="true"]'));
			await browser.click(chatRow(talk));
			await until(has("[data-composer-field]"));
			await everyKey(it_);
			assert.equal(await browser.evaluate(has("[data-choice], [data-reason], [data-confirm]")), null);
			await browser.click('[aria-label="New thread"]');
			await until(has('[aria-label="New thread: Work"]'));
			await everyKey(it_);
			assert.equal(await browser.evaluate(has("[data-choice], [data-reason], [data-confirm]")), null);
			const run = await view("one");
			assert.deepEqual([run.state, run.question?.id], ["waiting", 1]);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});
});
