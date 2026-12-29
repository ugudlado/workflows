// The rules of the clock on a real server: whose turn it is, when a schedule stops itself, what cannot be read, and an
// update of the plugin while it runs.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { owner, person } from "@earendil-works/pi-roam/v1/testing";
import { Hints, Schedules } from "../schedules.ts";
import type { Patch } from "./page.ts";
import { HOURS, models, type Scheduled, scheduled } from "./schedules-world.ts";
import { REFUSES, rowsOf, taskIn } from "./task-world.ts";

/** Thermoloop's list of runs fails while `NEEDS_YOU_UNREAD` is set. */
const UNREAD: Patch = [
	"extensions/roam/server.ts",
	"list: (input, ctx) => store.list(input, ctx),",
	`list: (input, ctx) => {
		if (process.env.NEEDS_YOU_UNREAD) throw new Error("no answer");
		return store.list(input, ctx);
	},`,
];
const task = { kind: "task", text: "Fix it" } as const;

/** From now on a task works until the server ends. */
const busy = (w: Scheduled) =>
	writeFileSync(
		join(w.cwd, ".workflows", "scripts", "task.js"),
		`export const meta = { description: "busy", args: { task: { type: "text", description: "What", positional: true, required: true, label: "task" }, local: { type: "boolean", description: "local" } }, exit: { done: 0 } };
title("Busy"); await sleep(600_000); return { status: "done", subject: "done", report: [] };`,
	);

it("starts one at a time, the next when that one asks, ends or worked for two hours", async () => {
	const w = await scheduled();
	try {
		const place = await w.project("Shop");
		taskIn(w);
		busy(w);
		const first = await w.add(place, { ...task, name: "First", when: { everyHours: 12 } }, models(w));
		const second = await w.add(place, { ...task, name: "Second", when: { everyHours: 12 } }, models(w));
		await w.reach(first);
		const open = (all: Awaited<ReturnType<Scheduled["starts"]>>) => all[0]?.state === "open";
		const state = async () => w.words([...(await w.starts(first)), ...(await w.starts(second))]).toSorted();
		while ((await state())[0] !== "open works") await w.settle(100);
		await w.settle(1_500);
		assert.deepEqual(await state(), ["open works", "waiting"]);
		assert.equal((await rowsOf(w)).length, 1);
		w.move(HOURS(2) - 60_000);
		await w.settle(1_000);
		assert.deepEqual(await state(), ["open works", "waiting"]);
		w.move(120_000);
		await w.startsAre(first, open);
		await w.startsAre(second, open);
		assert.equal((await rowsOf(w)).length, 2);

		// What the person starts by hand waits for none of them.
		const third = await w.add(place, { ...task, name: "Third", when: { everyHours: 12 } }, models(w));
		await w.call((held, ctx) => held.run({ id: third, key: "00000000-0000-7000-8000-000000000003" }, ctx));
		await w.startsAre(third, open);
	} finally {
		await w.close();
	}
});

it("misses a start that waited for more than a day, and holds back no later one for it", async () => {
	const w = await scheduled();
	try {
		const place = await w.project("Shop");
		taskIn(w);
		busy(w);
		const when = { everyHours: 12 } as const;
		const ids = [
			await w.add(place, { ...task, name: "First", when }, models(w)),
			await w.add(place, { ...task, name: "Second", when }, models(w)),
		];
		await w.reach(ids[0]!);
		const waits = async () => {
			for (const id of ids) if (w.words(await w.starts(id))[0] === "waiting") return id;
			return undefined;
		};
		await w.settle(3_000);
		const second = await waits();
		assert.ok(second !== undefined);
		w.move(HOURS(25));
		const all = await w.startsAre(second, (starts) => starts.length === 2 && starts[0]!.state === "open");
		assert.deepEqual(w.words(all), ["open works", "missed"]);
	} finally {
		await w.close();
	}
});

it("stops itself after three failures in a row, and is as new once it is on again", async () => {
	const w = await scheduled({ patches: [REFUSES] });
	try {
		const place = await w.project("Shop");
		taskIn(w);
		const id = await w.add(place, { ...task, text: "fail" }, models(w));
		for (let n = 1; n <= 3; n++) {
			await w.reach(id);
			// The second one is refused before it has a thread.
			process.env.NEEDS_YOU_REFUSE = n === 2 ? "1" : "";
			await w.startsAre(id, (all) => all.length === n && all[0]!.how === "failed");
		}
		const [last, second] = await w.starts(id);
		assert.match(last!.why!, /no such model/);
		assert.match(second!.why!, /refused by the test/);
		assert.equal(second!.thread, undefined);
		const { on, stopped, next } = await w.schedule(id);
		assert.deepEqual([on, stopped, next], [false, "failures", []]);
		w.move(HOURS(3));
		await w.settle(800);
		assert.equal((await w.starts(id)).length, 3);
		await w.call((held, ctx) => held.turn({ id, on: true }, ctx));
		await w.reach(id);
		await w.startsAre(id, (all) => all.length === 4 && all[0]!.how === "failed");
		assert.equal((await w.schedule(id)).on, true);
	} finally {
		delete process.env.NEEDS_YOU_REFUSE;
		await w.close();
	}
});

it("stops itself when its project is gone, or its person is no owner any more", async () => {
	const w = await scheduled({ script: ["Hello."] });
	try {
		const place = await w.project("Shop");
		const id = await w.add(place);
		await w.link.root(async (ctx) => {
			const pi = await ctx.get(Workspace, { workspace: w.pi });
			await withTicks(pi, "move")!.archiveWorkspace({ workspace: place, archived: true }, ctx);
		}, context);
		await w.reach(id);
		await w.startsAre(id, (all) => all[0]?.how === "failed");
		assert.deepEqual([(await w.schedule(id)).on, (await w.schedule(id)).stopped], [false, "place"]);

		// Vera is an owner, makes a schedule, and is one no more.
		const vera = await person(w.server, { name: "Vera", in: [w.pi], role: "admin" }, context);
		const owns = (owner: boolean) =>
			w.link.root(
				async (ctx) => (await ctx.get(AllPeople, {})).setOwner({ person: vera.person, owner }, ctx),
				context,
			);
		await owns(true);
		const hers = await w.server.client(vera, context);
		const its = await hers.root(
			async (ctx) =>
				(await ctx.get(Schedules, {})).add(
					{
						...{ key: "00000000-0000-7000-8000-0000000000aa", place: await w.project("Hers"), zone: "UTC" },
						...{ name: "Hers", kind: "chat", text: "say hello", when: { everyHours: 1 } },
					},
					ctx,
				),
			context,
		);
		// Her task is at work as she loses it: it holds nothing back.
		taskIn(w);
		busy(w);
		const key = "00000000-0000-7000-8000-0000000000ab";
		const home = await w.project("Hers too");
		const herTask = await hers.root(
			async (ctx) =>
				(await ctx.get(Schedules, {})).add(
					{
						...{ key, place: home, zone: "UTC", ...task, name: "Task", when: { everyHours: 1 } },
						models: models(w),
					},
					ctx,
				),
			context,
		);
		await hers.root(async (ctx) => (await ctx.get(Schedules, {})).run({ id: herTask, key }, ctx), context);
		await w.startsAre(herTask, (all) => all[0]?.state === "open");
		await owns(false);
		await w.reach(herTask);
		await w.startsAre(herTask, (all) => all.length === 2 && all[0]!.how === "failed");
		assert.equal((await w.schedule(herTask)).stopped, "owner");
		// Its chat was due at the same time.
		const [start] = await w.startsAre(its, (all) => all[0]?.how === "failed");
		assert.equal(start!.thread, undefined);
		assert.deepEqual([(await w.schedule(its)).on, (await w.schedule(its)).stopped], [false, "owner"]);
	} finally {
		await w.close();
	}
});

it("holds a thread that cannot be read for open", async () => {
	const w = await scheduled({ patches: [UNREAD] });
	try {
		const place = await w.project("Shop");
		taskIn(w);
		busy(w);
		const id = await w.add(place, task, models(w));
		await w.reach(id);
		await w.startsAre(id, (all) => all[0]?.state === "open");
		process.env.NEEDS_YOU_UNREAD = "1";
		await w.startsAre(id, (all) => all[0]?.how === "unread");
		await w.reach(id);
		assert.deepEqual(w.words(await w.startsAre(id, (all) => all.length === 2)), ["skipped unread", "open unread"]);
		delete process.env.NEEDS_YOU_UNREAD;
		await w.startsAre(id, (all) => all[1]?.how === "works");
	} finally {
		delete process.env.NEEDS_YOU_UNREAD;
		await w.close();
	}
});

it("says why a task cannot start without Thermoloop, and starts chats", async () => {
	const w = await scheduled({
		without: true,
		product: [
			["starts.ts", "START_MS = 60_000", "START_MS = 3_000"],
			["clock.ts", "TRIES_MS = 5 * 60_000", "TRIES_MS = 4_000"],
		],
	});
	try {
		const place = await w.project("Shop");
		const model = await w.scripted("Other", ["Hello."]);
		const its = await w.add(place, task, { picks: {}, roles: {}, model: model as never });
		await w.call((held, ctx) => held.run({ id: its, key: "00000000-0000-7000-8000-000000000001" }, ctx));
		const [start] = await w.startsAre(its, (all) => all[0]?.how === "failed");
		assert.match(start!.why!, /Thermoloop does not answer, or is not installed/);
		const chat = await w.add(place);
		await w.reach(chat);
		await w.startsAre(chat, (all) => all[0]?.how === "done");
	} finally {
		await w.close();
	}
});

it("has one clock after an update of the plugin and after a restart", async () => {
	// Each loop of the clock says its number at each pass.
	const w = await scheduled({
		script: ["Hello.", "Hello."],
		product: [
			[
				"clock.ts",
				"const run = async (ctx: Context) => {",
				"const run = async (ctx: Context) => {\n\t\t\tconst g = globalThis as { loops?: number; passes?: number[] };\n\t\t\tconst mine = (g.loops = (g.loops ?? 0) + 1);",
			],
			[
				"clock.ts",
				"asked = false;\n\t\t\t\ttry {",
				"asked = false;\n\t\t\t\t(g.passes ??= []).push(mine);\n\t\t\t\ttry {",
			],
		],
	});
	const g = globalThis as { loops?: number; passes?: number[] };
	try {
		const place = await w.project("Shop");
		const id = await w.add(place);
		const file = join(w.own, "clock.ts");
		writeFileSync(file, readFileSync(file, "utf8").replace("EVERY_MS = 200", "EVERY_MS = 150"));
		await until(w.server.plugins, ({ dirty }) => dirty.length > 0, context);
		assert.doesNotMatch(JSON.stringify(await w.server.apply(context)), /"failed":\[[^\]]/);
		await w.settle(1_000);
		assert.equal(g.loops, 2, "the update made a new clock");
		g.passes = [];
		await w.settle(1_500);
		assert.deepEqual([...new Set(g.passes)], [2]);
		assert.ok(g.passes.length >= 3);
		await w.reach(id);
		await w.startsAre(id, (all) => all.length === 1 && all[0]!.how === "done");

		// The time that comes while the server is down is started after it.
		const [, , later] = (await w.schedule(id)).next;
		const again = await w.server.restart(context);
		try {
			w.move(later! - w.now() + 1_000);
			g.passes = [];
			const link = await again.client(await owner(again, context), context);
			const all = await link.root(
				async (ctx) =>
					until(
						(await ctx.get(Schedules, {})).starts,
						([first]) => first?.how === "done" && first.due === later,
						ctx,
					),
				context,
			);
			assert.equal(all.length, 2);
			assert.deepEqual([...new Set(g.passes)], [3]);
		} finally {
			await again.close(context);
		}
	} finally {
		delete g.loops;
		delete g.passes;
		await w.close();
	}
});

it("lets a single time wait for the open thread, and drops what waits when it is switched off", async () => {
	const w = await scheduled();
	try {
		const place = await w.project("Shop");
		taskIn(w);
		busy(w);
		const date = new Date(w.now() + HOURS(48)).toISOString().slice(0, 10);
		const once = await w.add(place, { ...task, when: { date, at: "09:00" } }, models(w));
		const [due] = (await w.schedule(once)).next;
		w.move(due! - w.now() - 60_000);
		await w.call((held, ctx) => held.run({ id: once, key: "00000000-0000-7000-8000-000000000001" }, ctx));
		const [open] = await w.startsAre(once, (all) => all[0]?.state === "open");
		w.move(120_000);
		await w.settle(800);
		assert.equal((await w.starts(once)).length, 1);
		assert.equal((await w.schedule(once)).on, true);
		// The other one waits behind it, and is dropped by its switch.
		const other = await w.add(place, { ...task, when: { everyHours: 1 } }, models(w));
		await w.reach(other);
		await w.startsAre(other, (all) => all[0]?.state === "waiting");
		await w.call((held, ctx) => held.turn({ id: other, on: false }, ctx));
		assert.deepEqual(await w.starts(other), []);
		await w.runs((runs, ctx) => runs.stop({ key: open!.thread! }, ctx));
		const all = await w.startsAre(once, (its) => its.length === 2 && its[0]!.state === "open");
		assert.deepEqual([all[0]!.due, w.words(all)], [due, ["open works", "ended stopped"]]);
		assert.equal((await w.schedule(once)).stopped, "once");
	} finally {
		await w.close();
	}
});

it("is an owner's alone, with at most 20 that are on", async () => {
	const w = await scheduled();
	try {
		const place = await w.project("Shop");
		const refusals = async (who: Awaited<ReturnType<typeof person>>, at: WorkspaceId) => {
			const link = await w.server.client(who, context);
			await assert.rejects(
				link.root(async (ctx) => (await ctx.get(Schedules, {})).zone({ zone: "UTC" }, ctx), context),
			);
			await assert.rejects(
				link.root(async (ctx) => (await ctx.get(Hints, { session: at as never })).hint({}, ctx), context),
				/only a session asks for its own hint/,
			);
		};
		await refusals(await person(w.server, { name: "Vera", in: [w.pi], role: "admin" }, context), place);
		const ids: string[] = [];
		for (let n = 0; n < 20; n++) ids.push(await w.add(place, { name: `Number ${n}` }));
		await assert.rejects(w.add(place), /At most 20 schedules can be on/);
		await w.call((held, ctx) => held.turn({ id: ids[0]!, on: false }, ctx));
		await w.add(place);
		await assert.rejects(
			w.call((held, ctx) => held.turn({ id: ids[0]!, on: true }, ctx)),
			/At most 20 schedules can be on/,
		);
		await assert.rejects(w.add(place, { when: { date: "2026-01-01", at: "09:00" } }), /This time is past|At most 20/);
	} finally {
		await w.close();
	}
});
