// The clock on a real server: a chat and a task start as the owner, once, at their time; what is late, still open, queued
// or fails.
import assert from "node:assert/strict";
import { it } from "node:test";
import { CRASHES, HOURS, models, scheduled } from "./schedules-world.ts";
import { rowsOf, taskIn } from "./task-world.ts";

it("starts a chat at its time, once, and goes on to the next", async () => {
	const w = await scheduled({ script: ["Hello.", "Hello again."] });
	try {
		const place = await w.project("Shop");
		const id = await w.add(place, { name: "Say hello" });
		const before = await w.schedule(id);
		assert.equal(before.on, true);
		assert.equal(before.next.length, 3);
		await w.settle(600);
		assert.deepEqual(await w.starts(id), []);
		await w.reach(id);
		const [first] = await w.startsAre(id, (all) => all[0]?.how === "done");
		assert.match(first!.thread!, /^chat\//);
		assert.equal(first!.due, before.next[0]);
		assert.equal((await w.schedule(id)).next[0], before.next[1]);
		// Later passes at the same time start nothing more.
		await w.settle(800);
		assert.equal((await w.starts(id)).length, 1);
		await w.page.open(`/-/${first!.thread}?app=ugudlado.needsyou.home`);
		await w.seen("Hello.");
		await w.seen("say hello");
		await w.reach(id);
		await w.startsAre(id, (all) => all.length === 2 && all[0]!.how === "done");
	} finally {
		await w.close();
	}
});

it("starts a task, and none beside one that waits for the person", async () => {
	const w = await scheduled({ script: ["planned", "built", "planned", "built"] });
	try {
		const place = await w.project("Shop");
		taskIn(w);
		const id = await w.add(place, { name: "Fix the slowest test", kind: "task", text: "Fix it" }, models(w));
		await w.reach(id);
		const [first] = await w.startsAre(id, (all) => all[0]?.how === "done");
		assert.equal(first!.thread, first!.start);
		assert.equal((await rowsOf(w)).length, 1);

		// From now on the workflow asks.
		const { writeFileSync } = await import("node:fs");
		const { join } = await import("node:path");
		writeFileSync(
			join(w.cwd, ".workflows", "scripts", "task.js"),
			`export const meta = { description: "asks", args: { task: { type: "text", description: "What", positional: true, required: true, label: "task" }, local: { type: "boolean", description: "local" } }, exit: { done: 0 } };
title("Asks"); phase("approve-plan", []); const said = await input("Is the plan good?"); return { status: "done", subject: "done", report: [said] };`,
		);
		await w.reach(id);
		const [second] = await w.startsAre(id, (all) => all[0]?.how === "asks");
		await w.reach(id);
		assert.deepEqual(w.words(await w.startsAre(id, (all) => all.length === 3)), [
			"skipped asks",
			"open asks",
			"ended done",
		]);
		await assert.rejects(
			w.call((held, ctx) => held.run({ id, key: "00000000-0000-7000-8000-000000000001" }, ctx)),
			/Only one can be open/,
		);
		await w.elsewhere(second!.thread!, "yes");
		await w.startsAre(id, (all) => all[1]?.how === "done");
		await w.reach(id);
		assert.deepEqual(
			w.words(await w.startsAre(id, (all) => all.length === 4 && all[0]!.how === "asks")).slice(0, 2),
			["open asks", "skipped asks"],
		);
	} finally {
		await w.close();
	}
});

it("starts once for the times missed in a day, and none for longer", async () => {
	const w = await scheduled({ script: ["Hello.", "Hello again."] });
	try {
		const place = await w.project("Shop");
		const id = await w.add(place, { when: { everyHours: 1 } });
		const [due] = (await w.schedule(id)).next;
		// Off for five hours: five times were due.
		await w.reach(id, HOURS(5));
		const [late] = await w.startsAre(id, (all) => all[0]?.how === "done");
		assert.equal((await w.starts(id)).length, 1);
		assert.equal(late!.due, due! + HOURS(5));
		const daily = await w.add(place, { when: { days: ["mon"], at: "09:00" } });
		await w.reach(daily, HOURS(30));
		assert.deepEqual(w.words(await w.startsAre(daily, (all) => all.length === 1)), ["missed"]);
		assert.equal((await w.schedule(daily)).on, true);

		const soon = new Date(w.now() + HOURS(48)).toISOString().slice(0, 10);
		const once = await w.add(place, { when: { date: soon, at: "09:00" } });
		await w.reach(once, HOURS(30));
		assert.deepEqual(w.words(await w.startsAre(once, (all) => all.length === 1)), ["missed"]);
		const over = await w.schedule(once);
		assert.deepEqual([over.on, over.stopped, over.next], [false, "once", []]);
		await assert.rejects(
			w.call((held, ctx) => held.turn({ id: once, on: true }, ctx)),
			/This time is past/,
		);
	} finally {
		await w.close();
	}
});

for (const step of ["before made", "after made"])
	it(`a stop of the server ${step} gives no second thread`, async () => {
		const w = await scheduled({ script: ["Hello.", "planned", "built"], product: CRASHES });
		try {
			const place = await w.project("Shop");
			taskIn(w);
			/** Until the server stopped there; what the clock does next may already be on its way. */
			const crashed = async () => {
				const end = Date.now() + 20_000;
				while (process.env.NEEDS_YOU_CRASHED === undefined && Date.now() < end) await w.settle(50);
				assert.ok(process.env.NEEDS_YOU_CRASHED !== undefined, "it did not stop there");
				delete process.env.NEEDS_YOU_CRASH;
				delete process.env.NEEDS_YOU_CRASHED;
			};
			process.env.NEEDS_YOU_CRASH = step;
			const chat = await w.add(place, { name: "Chat" });
			await w.reach(chat);
			await crashed();
			const [started] = await w.startsAre(chat, (all) => all[0]?.how === "done");
			await w.page.open(`/-/${started!.thread}?app=ugudlado.needsyou.home`);
			await w.seen("Hello.");
			const times = await w.browser.evaluate<number>(
				`document.querySelector("main").innerText.split("say hello").length - 1`,
			);
			assert.equal(times, 1, "the prompt was sent once");
			assert.equal((await w.starts(chat)).length, 1);
			await w.call((held, ctx) => held.turn({ id: chat, on: false }, ctx));

			process.env.NEEDS_YOU_CRASH = step;
			const task = await w.add(place, { name: "Task", kind: "task" }, models(w));
			await w.reach(task);
			await crashed();
			await w.startsAre(task, (all) => all[0]?.how === "done");
			assert.equal((await rowsOf(w)).length, 1);
		} finally {
			await w.close();
		}
	});
