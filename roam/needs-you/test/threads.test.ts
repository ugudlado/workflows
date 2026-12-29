// The list as data: what a thread says and where it stands (DESIGN-projects.md, criteria 1 to 5 and 16). Pure.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { asksOf } from "../asking.ts";
import { type Chat, countOf, listOf, RUN_QUESTION, type Shape, shownOf, workOf } from "../threads.ts";
import type { RunRow } from "../vendor/thermoloop/extensions/roam/contract.ts";

const row = (key: string, startedAt: number, more: Record<string, unknown> = {}): RunRow =>
	({
		key,
		title: key,
		workflow: "task",
		state: "waiting",
		phase: "approve-plan",
		question: 1,
		startedAt,
		session: `run-${key}`,
		folder: "/",
		place: "w",
		...more,
	}) as RunRow;
const goes = (key: string, at: number, more: Record<string, unknown> = {}) =>
	row(key, at, { state: "running", phase: "build", question: undefined, ...more });
const over = (key: string, at: number, more: Record<string, unknown> = {}) =>
	row(key, 0, { state: "completed", phase: "ship", question: undefined, endedAt: at, ...more });
const chat = (session: string, at: number, more: Partial<Chat> = {}): Chat => ({
	session,
	place: "w",
	title: session,
	mark: "idle",
	at,
	...more,
});

const PROJECTS = [
	{ id: "z", name: "zeta" },
	{ id: "w", name: "alpha" },
];
const of = (more: Partial<Parameters<typeof workOf>[0]>) =>
	workOf({ pi: "pi", projects: PROJECTS, chats: [], runs: [], asks: [], sent: {}, ...more });
const keys = (threads: readonly { key: string }[]) => threads.map(({ key }) => key);
const agent = (session: string, at: number) => ({ session, type: "pi.things.question", at });

describe("the list", () => {
	it("has what needs you on top: tasks as before, then chats by the oldest request", () => {
		const got = of({
			runs: [row("late", 9), row("held", 1, { held: true }), row("early", 2)],
			chats: [chat("young", 1), chat("old", 2), chat("quiet", 3)],
			asks: [agent("young", 50), agent("old", 20), agent("young", 40), agent("old", 90)],
		});
		assert.deepEqual(keys(got.needs), ["early", "late", "held", "chat/old", "chat/young"]);
		assert.deepEqual(
			got.needs.map(({ says, at }) => [says, at]),
			[
				["Plan to approve", 2],
				["Plan to approve", 9],
				["Its chat has the question", 1],
				["Asks you", 20],
				["Asks you", 40],
			],
		);
		// Each thread stands once: its project has the others, and the count.
		const [alpha, zeta] = got.groups;
		assert.deepEqual([alpha!.name, keys(alpha!.threads), alpha!.need], ["alpha", ["chat/quiet"], 5]);
		assert.deepEqual([zeta!.name, zeta!.threads.length, zeta!.need], ["zeta", 0, 0]);
		assert.equal(got.groups.length, 2);
	});

	it("has a project's threads with those that work first, then the newest", () => {
		const got = of({
			runs: [over("ended", 70), goes("old", 10), goes("new", 30)],
			chats: [chat("talk", 100), chat("busy", 20, { mark: "working" })],
		});
		assert.deepEqual(keys(got.groups[0]!.threads), ["new", "chat/busy", "old", "chat/talk", "ended"]);
	});

	it("puts what is in no project it knows under No project, last, only when there is one", () => {
		assert.deepEqual(
			of({}).groups.map(({ name }) => name),
			["alpha", "zeta"],
		);
		const got = of({
			runs: [over("none", 1, { place: undefined }), over("gone", 2, { place: "deleted" })],
			chats: [chat("loose", 3, { place: "pi" })],
		});
		assert.deepEqual(
			got.groups.map(({ name, threads }) => [name, keys(threads)]),
			[
				["alpha", []],
				["zeta", []],
				["No project", ["chat/loose", "gone", "none"]],
			],
		);
		// Also when its only thread needs you.
		assert.equal(of({ runs: [row("a", 1, { place: "pi" })] }).groups.at(-1)!.name, "No project");
	});

	it("says one status in words for each thread", () => {
		const says = (more: RunRow) => {
			const got = of({ runs: [more] });
			return [...got.needs, ...got.groups[0]!.threads][0]!.says;
		};
		assert.equal(says(row("a", 1)), "Plan to approve");
		assert.equal(says(row("a", 1, { phase: "build" })), "Asks you");
		assert.equal(says(goes("a", 1)), "Build · 4 of 7");
		assert.equal(says(goes("a", 1, { phase: "ship" })), "Draft pull request · 7 of 7");
		assert.equal(says(goes("a", 1, { phase: "check-answer" })), "Check of the answer");
		assert.equal(says(goes("a", 1, { phase: "prepare" })), "Setting up");
		assert.equal(says(goes("a", 1, { waitsFor: "mac-mini" })), "Waits for mac-mini");
		const low = { phase: "review", next: ["free memory", "ship"] };
		assert.equal(says(goes("a", 1, low)), "Review · waits for free memory");
		assert.equal(says(goes("a", 1, { ...low, waitsFor: "mac-mini" })), "Waits for mac-mini");
		assert.equal(says(goes("a", 1, { ...low, next: ["ship"] })), "Review · 6 of 7");
		assert.equal(says(row("a", 1, low)), "Asks you");
		assert.equal(says(goes("a", 1, { workflow: "other", phase: undefined })), "Working");
		const report = "Draft pull request: https://github.com/octo/hello/pull/47\nThe rest.";
		assert.equal(says(over("a", 1, { says: report })), "Draft PR #47");
		assert.equal(says(over("a", 1, { lands: [{ pull: "https://github.com/octo/hello/pull/8" }] })), "Draft PR #8");
		assert.equal(says(over("a", 1)), "Done");
		assert.equal(says(over("a", 1, { state: "failed", phase: "check" })), "Failed at Checks");
		assert.equal(says(over("a", 1, { short: "blocked", phase: "build" })), "Failed at Build");
		assert.equal(says(over("a", 1, { state: "stopped" })), "Stopped");
		assert.equal(says(over("a", 1, { short: "stopped" })), "Stopped");

		const chats = of({
			chats: [
				chat("w", 4, { mark: "working" }),
				chat("f", 3, { mark: "failed" }),
				chat("u", 2, { mark: "unread" }),
				chat("i", 1),
			],
		});
		assert.deepEqual(
			chats.groups[0]!.threads.map(({ says, unread }) => [says, unread]),
			[
				["Working", false],
				["Failed", false],
				["New answer", true],
				["", false],
			],
		);
	});

	it("marks the task whose agent asks, not a chat, and never counts the run's own question as one", () => {
		const runs = [
			goes("busy", 1, { lands: [{ session: "land-busy" }] }),
			goes("landing", 2, { lands: [{ session: "land-2" }] }),
			row("asks", 3),
		];
		const asks = [
			agent("run-busy", 5),
			agent("land-2", 6),
			{ session: "run-asks", type: RUN_QUESTION, at: 7 },
			{ session: "nobody", type: "pi.things.question", at: 8 },
		];
		const got = of({ runs, asks });
		assert.deepEqual(
			got.needs.map(({ key, says }) => [key, says]),
			[
				["busy", "Asks you"],
				["landing", "Asks you"],
				["asks", "Plan to approve"],
			],
		);
		// Without Thermoloop the sessions of a run are still no chats: a chat is what the list of chats holds.
		assert.deepEqual(of({ asks }).needs, []);
		// Home counts the tasks and the sessions that are no run's and no land's.
		assert.equal(countOf(runs, asks), 4);
		assert.equal(countOf(runs, [...asks, agent("nobody", 9)]), 4);
		assert.equal(countOf([goes("quiet", 1)], [{ session: "run-quiet", type: RUN_QUESTION, at: 1 }]), 0);
	});

	it("does not count a request that no session raised", () => {
		assert.deepEqual(asksOf([{ type: "t", raisedAt: 1 }]), []);
		assert.deepEqual(asksOf([{ type: "t", raisedAt: 1, conversation: { session: "s" } }]), [
			{ session: "s", type: "t", at: 1 },
		]);
	});

	it("keeps a task that waits for its machine or for memory with those that work, with a look of its own", () => {
		const runs = [
			goes("low", 1, { next: ["free memory"] }),
			goes("away", 2, { waitsFor: "mac-mini" }),
			goes("busy", 3),
			over("over", 9),
		];
		const got = of({ runs }).groups[0]!.threads;
		assert.deepEqual(
			got.map(({ key, look }) => [key, look]),
			[
				["busy", "working"],
				["away", "paused"],
				["low", "paused"],
				["over", "done"],
			],
		);
		// What was just answered: the list may not know yet that it goes on.
		const sent = { low: { question: 1, label: "Started", at: 0 } } as never;
		assert.equal(of({ runs, sent }).groups[0]!.threads.find(({ key }) => key === "low")!.look, "working");
	});

	it("shows the working threads and four more, the open one, and keeps folds out of the order", () => {
		const got = of({
			runs: [goes("w1", 1), goes("w2", 2), ...[1, 2, 3, 4, 5, 6].map((n) => over(`e${n}`, 100 - n))],
		});
		const [alpha] = got.groups;
		assert.deepEqual(keys(shownOf(alpha!, false, "")), ["w2", "w1", "e1", "e2", "e3", "e4"]);
		assert.deepEqual(keys(shownOf(alpha!, false, "e6")), ["w2", "w1", "e1", "e2", "e3", "e4", "e6"]);
		assert.equal(shownOf(alpha!, true, "").length, 8);
		const needs = of({ runs: [row("ask", 1), goes("w1", 1), over("end", 2, { place: "z" })] });
		const order = (folded: string[]) => keys(shaped(needs, { group: "project", folded: new Set(folded) }).order);
		assert.deepEqual(order([]), ["ask", "w1", "end"]);
		assert.deepEqual(order(["w"]), ["ask", "end"]);
	});
});

/** Three places: alpha (w), zeta (z) and "No project" (pi). */
const PLACES = new Set(["w", "z", "pi"]);
const shaped = (work: ReturnType<typeof of>, more: Partial<Shape> = {}) =>
	listOf(work, PLACES, {
		group: "none",
		filter: new Set(),
		search: "",
		folded: new Set(),
		all: new Set(),
		pages: 0,
		open: "",
		...more,
	});

describe("the list as it is shaped", () => {
	const mixed = () =>
		of({
			runs: [row("Ask w", 1), row("Ask z", 2, { place: "z" }), goes("Build it", 10), over("Old end", 3)],
			chats: [
				chat("Busy talk", 20, { mark: "working", place: "z" }),
				chat("Loose words", 30, { place: "pi" }),
				chat("Late talk", 40),
			],
		});

	it("has Needs you, Working and Recent when grouped by nothing", () => {
		const got = shaped(mixed());
		assert.deepEqual(keys(got.needs), ["Ask w", "Ask z"]);
		assert.deepEqual(keys(got.working), ["chat/Busy talk", "Build it"]);
		assert.deepEqual(keys(got.recent), ["chat/Late talk", "chat/Loose words", "Old end"]);
		assert.deepEqual(keys(got.order), [...keys(got.needs), ...keys(got.working), ...keys(got.recent)]);
		assert.deepEqual([got.elsewhere, got.more, got.groups.length, got.found], [0, 0, 0, undefined]);
	});

	it("shows twenty of Recent, twenty more on each press, and always the open one", () => {
		const work = of({ runs: Array.from({ length: 45 }, (_, n) => over(`e${n}`, 100 - n)) });
		assert.deepEqual([shaped(work).recent.length, shaped(work).more], [20, 25]);
		assert.deepEqual([shaped(work, { pages: 1 }).recent.length, shaped(work, { pages: 1 }).more], [40, 5]);
		const open = shaped(work, { open: "e44" });
		assert.deepEqual([open.recent.length, open.recent.at(-1)!.key, open.more], [21, "e44", 24]);
	});

	it("has a filter with several projects and No project, and says what needs you elsewhere", () => {
		const one = shaped(mixed(), { filter: new Set(["z"]) });
		assert.deepEqual([keys(one.needs), one.elsewhere], [["Ask z"], 1]);
		assert.deepEqual(keys(one.order), ["Ask z", "chat/Busy talk"]);
		const two = shaped(mixed(), { filter: new Set(["z", "pi"]), group: "project" });
		assert.deepEqual(
			two.groups.map(({ group }) => group.name),
			["zeta", "No project"],
		);
		assert.deepEqual(keys(two.order), ["Ask z", "chat/Busy talk", "chat/Loose words"]);
		// A project that is gone drops out; with none left, all show.
		assert.equal(shaped(mixed(), { filter: new Set(["gone", "z"]) }).elsewhere, 1);
		assert.equal(shaped(mixed(), { filter: new Set(["gone"]) }).order.length, 7);
	});

	it("shows a folded project's open thread, and no other", () => {
		const got = shaped(mixed(), { group: "project", folded: new Set(["w"]), open: "Old end" });
		assert.deepEqual(keys(got.groups[0]!.shown), ["Old end"]);
		assert.deepEqual(keys(shaped(mixed(), { group: "project", folded: new Set(["w"]) }).groups[0]!.shown), []);
	});

	it("searches by words of the title, over what is folded and cut, within the filter", () => {
		const work = of({
			runs: [row("Ask talk", 1, { place: "z" }), ...Array.from({ length: 30 }, (_, n) => over(`Fix ${n}`, 100 - n))],
			chats: [chat("Talk about the fix", 5, { place: "z" })],
		});
		const got = shaped(work, { search: " fix  29 " });
		assert.deepEqual([keys(got.found!), keys(got.order)], [["Fix 29"], ["Fix 29"]]);
		// A search does not hide that something needs the person.
		assert.deepEqual([got.unfound, shaped(work, { search: "talk" }).unfound, shaped(work).unfound], [1, 0, 0]);
		assert.deepEqual(keys(shaped(work, { search: "TALK", group: "project", folded: new Set(["z"]) }).found!), [
			"Ask talk",
			"chat/Talk about the fix",
		]);
		const filtered = shaped(work, { search: "talk", filter: new Set(["w"]) });
		assert.deepEqual([filtered.found, filtered.elsewhere], [[], 1]);
	});
});

describe("threads of schedules", () => {
	const starts = [
		{ schedule: "a", due: 1, thread: "old" },
		{ schedule: "a", due: 2, thread: "chat/middle" },
		{ schedule: "a", due: 3, thread: "new" },
		{ schedule: "a", due: 4, thread: "deleted-thread" },
		{ schedule: "gone", due: 1, thread: "first" },
		{ schedule: "gone", due: 2, thread: "second" },
	];
	const work = (more: Partial<Parameters<typeof workOf>[0]> = {}) =>
		of({
			runs: [over("old", 10), over("new", 30), over("first", 5), over("second", 6), over("other", 1)],
			chats: [chat("middle", 20)],
			starts,
			schedules: [{ id: "a" }],
			...more,
		});
	const shape: Shape = {
		group: "none",
		filter: new Set(),
		search: "",
		folded: new Set(),
		all: new Set(),
		pages: 0,
		open: "",
	};
	const places = new Set(["w", "z", "pi"]);

	it("marks each, and shows only the newest of a schedule that is there", () => {
		const listing = listOf(work(), places, shape);
		assert.deepEqual(keys(listing.recent).toSorted(), ["first", "new", "other", "second"]);
		const marks = Object.fromEntries(listing.recent.map(({ key, scheduled }) => [key, scheduled ?? false]));
		assert.deepEqual(marks, { new: true, second: true, first: true, other: false });
	});

	it("shows an older one that is open, works, needs the person, or is searched for", () => {
		assert.ok(keys(listOf(work(), places, { ...shape, open: "old" }).recent).includes("old"));
		const busy = work({ runs: [goes("old", 10), over("new", 30)] });
		assert.deepEqual(keys(listOf(busy, places, shape).working), ["old"]);
		const paused = work({ runs: [goes("old", 10, { next: ["free memory"] }), over("new", 30)] });
		assert.deepEqual(
			listOf(paused, places, shape).working.map(({ key, look }) => [key, look]),
			[["old", "paused"]],
		);
		const asks = work({ runs: [row("old", 10), over("new", 30)] });
		assert.deepEqual(keys(listOf(asks, places, shape).needs), ["old"]);
		// The newest one asks: no older one takes its place in "Recent".
		const newest = work({ runs: [over("old", 10), row("new", 30)], chats: [] });
		assert.deepEqual(keys(listOf(newest, places, shape).recent), []);
		assert.deepEqual(keys(listOf(work(), places, { ...shape, search: "middle" }).found!), ["chat/middle"]);
	});

	it("does the same grouped by project, and keeps all for the page of the project", () => {
		const listing = listOf(work(), places, { ...shape, group: "project" });
		const alpha = listing.groups.find(({ group }) => group.place === "w")!;
		assert.deepEqual(keys(alpha.shown).toSorted(), ["first", "new", "other", "second"]);
		assert.equal(alpha.more, 0);
		assert.equal(work().groups.find((group) => group.place === "w")!.threads.length, 6);
	});
});
