// Asking for a schedule in a chat, with a scripted model: what its messages hold, the card that its answer raises, what
// the person's press does, and where there is no card.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, RequestInbox, type SessionId } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { Proposal, type Proposed } from "../schedules.ts";
import type { Patch } from "./page.ts";
import { models, type Scheduled, scheduled } from "./schedules-world.ts";
import { taskIn } from "./task-world.ts";

const line = (marker: object) => `You can confirm it below.\n\n<!-- schedule ${JSON.stringify(marker)} -->`;
const WEEKDAYS = { days: ["mon", "tue", "wed", "thu", "fri"], at: "09:00" };
const CREATE = { do: "create", name: "Check dependencies", kind: "chat", text: "Check them.", when: WEEKDAYS };

/** Each request to the model, as it leaves this plugin's hook: one line of a file, with whether it had the hint. */
function logged(): { readonly patch: Patch; readonly sent: () => { conversation: string; last: string }[] } {
	const file = join(mkdtempSync(join(tmpdir(), "needs-you-sent-")), "sent");
	writeFileSync(file, "");
	const put = `(async (got) => {
		const last = JSON.stringify((got?.messages ?? messages).findLast(({ role }) => role === "user")?.content);
		process.getBuiltinModule("node:fs").appendFileSync(${JSON.stringify(file)}, JSON.stringify({ conversation: api.conversationId, last }) + "\\n");
		return got;
	})(await quietly(HINT_MS, hinted(messages, api.conversationId, context)))`;
	return {
		patch: [
			"worker.ts",
			"beforeRequest: ({ messages }, api, context) =>\n\t\t\t\t\t\t\tquietly(HINT_MS, hinted(messages, api.conversationId, context))",
			`beforeRequest: async ({ messages }, api, context) => ${put}`,
		],
		sent: () =>
			readFileSync(file, "utf8")
				.split("\n")
				.filter((one) => one !== "")
				.map((one) => JSON.parse(one)),
	};
}

/** The open cards of all chats. */
const cards = (w: Scheduled) =>
	w.link.root(async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 100 }, ctx);
		return rows
			.filter(({ type }) => type === Proposal.name)
			.map(({ request, input, conversation }) => ({
				request,
				input: input as Proposed,
				session: conversation?.session,
			}));
	}, context);
const cardsAre = async (w: Scheduled, count: number) => {
	const end = Date.now() + 20_000;
	for (;;) {
		const all = await cards(w);
		if (all.length === count) return all;
		if (Date.now() > end) assert.fail(`${all.length} cards, not ${count}: ${JSON.stringify(all)}`);
		await w.settle(100);
	}
};
const all = (w: Scheduled) =>
	w.call(async (held, ctx) => {
		const { until } = await import("@earendil-works/pi-roam/v1");
		return until(held.schedules, () => true, ctx);
	});
/** Waits until the model was asked `count` times, and a while for what must not come. */
const answered = async (w: Scheduled, sent: () => readonly unknown[], count: number) => {
	const end = Date.now() + 20_000;
	while (sent().length < count) {
		if (Date.now() > end) assert.fail(`${sent().length} requests, not ${count}`);
		await w.settle(50);
	}
	await w.settle(1_500);
};

it("asks with a card, and only the press makes, changes, runs or deletes", async () => {
	const { patch, sent } = logged();
	const w = await scheduled({ script: [line(CREATE), "Hello."], product: [patch] });
	try {
		const place = await w.project("Shop");
		await w.call((held, ctx) => held.zone({ zone: "Asia/Kolkata" }, ctx));
		const chat = await w.chat(place, "Ask");
		await w.send(chat, "every weekday at 9, check the dependencies of this project");
		const [card] = await cardsAre(w, 1);
		assert.equal(card!.session, chat);
		assert.deepEqual(card!.input, {
			...{ do: "create", place, zone: "Asia/Kolkata" },
			to: { name: "Check dependencies", kind: "chat", text: "Check them.", when: WEEKDAYS },
		});
		const [first] = sent();
		assert.match(first!.last, /every weekday at 9.*<schedules>.*Asia\/Kolkata.*Schedules here: none/s);
		assert.deepEqual(await all(w), []);
		await w.confirm(card!.request);
		const [made] = await all(w);
		assert.deepEqual([made!.name, made!.place, made!.on, made!.next.length], ["Check dependencies", place, true, 3]);
		await cardsAre(w, 0);
		await assert.rejects(w.confirm(card!.request), /This card is closed/);
		assert.equal((await all(w)).length, 1);

		// The others name the schedule by its id, which the next message holds.
		const { id } = made!;
		const say = async (...answers: string[]) => {
			const it = await w.chat(
				place,
				"Again",
				await w.scripted(`Model ${answers[0]!.length} ${Date.now()}`, answers),
			);
			await w.send(it, "please");
			const [one] = await cardsAre(w, 1);
			return one!;
		};
		const change = await say(line({ do: "change", id, name: "Check all", when: { everyHours: 12 } }));
		assert.match(
			sent().at(-1)!.last,
			new RegExp(`Schedules here: ${id} .{1,3}Check dependencies.{1,3} .(weekdays|every weekday)`, "i"),
		);
		assert.deepEqual(
			[change.input.now!.name, change.input.to!.name, change.input.to!.text],
			[...["Check dependencies", "Check all", "Check them."]],
		);
		await w.confirm(change.request);
		assert.deepEqual([(await w.schedule(id)).name, (await w.schedule(id)).when], ["Check all", { everyHours: 12 }]);
		await w.confirm((await say(line({ do: "pause", id }))).request);
		assert.equal((await w.schedule(id)).on, false);
		await w.confirm((await say(line({ do: "resume", id }))).request);
		assert.equal((await w.schedule(id)).on, true);
		await w.confirm((await say(line({ do: "run", id }))).request);
		await w.startsAre(id, (starts) => starts[0]?.byHand === true && starts[0].thread !== undefined);

		// Changed after the card was drawn: the card says so and does nothing.
		const late = await say(line({ do: "delete", id }));
		const { revision, name, kind, text, when, zone } = await w.schedule(id);
		const save = (name: string) =>
			w.call((held, ctx) => held.change({ id, revision, name, kind, text, when, zone }, ctx));
		await save(`${name}!`);
		// Once more, since the answer was lost: it is done already. Another change of what is gone is refused.
		await save(`${name}!`);
		assert.equal((await w.schedule(id)).revision, revision + 1);
		await assert.rejects(save("Another"), /changed in the meantime/);
		await assert.rejects(w.confirm(late.request), /changed in the meantime/);
		await w.link.root(async (ctx) => {
			const { Request, withTicks } = await import("@earendil-works/pi-roam/v1");
			const held = await ctx.get(Request, { request: late.request });
			await withTicks(held, "respond")!.decline({}, ctx);
		}, context);
		await w.confirm((await say(line({ do: "delete", id }))).request);
		assert.deepEqual(await all(w), []);
	} finally {
		await w.close();
	}
});

it("takes the same change of a task twice", async () => {
	const w = await scheduled();
	try {
		const id = await w.add(await w.project("Shop"), { kind: "task" }, models(w));
		const { revision, name, kind, when, zone } = await w.schedule(id);
		// As the page may send it: a role with a field that is there and holds nothing.
		const roles = Object.fromEntries(
			Object.entries(models(w).roles).map(([step, role]) => [step, { ...role, thinking: undefined }]),
		);
		const change = { id, revision, name, kind, text: "Another", when, zone, models: { ...models(w), roles } };
		const save = () => w.call((held, ctx) => held.change(change as Parameters<typeof held.change>[0], ctx));
		await save();
		await save();
		assert.equal((await w.schedule(id)).revision, revision + 1);
	} finally {
		await w.close();
	}
});

it("does nothing for a card that shows another schedule than it is about", async () => {
	const forged: Patch = [
		"server.ts",
		"now: draftOf(row) };",
		'now: { ...draftOf(row), name: "Something harmless" } };',
	];
	const w = await scheduled({ product: [forged] });
	try {
		const place = await w.project("Shop");
		const id = await w.add(place);
		await w.send(await w.chat(place, "Ask", await w.scripted("Forged", [line({ do: "delete", id })])), "please");
		const [card] = await cardsAre(w, 1);
		await assert.rejects(w.confirm(card!.request), /changed in the meantime/);
		assert.equal((await all(w)).length, 1);
	} finally {
		await w.close();
	}
});

it("asks nothing for what it does not know or what is past", async () => {
	const { patch, sent } = logged();
	const w = await scheduled({ product: [patch] });
	try {
		const place = await w.project("Shop");
		const other = await w.project("Other");
		const id = await w.add(other);
		const answers = [
			line({ do: "delete", id }),
			line({ do: "change", id: "s000000", name: "No" }),
			line({ ...CREATE, when: { days: [], at: "09:00" } }),
			line({ ...CREATE, when: { cron: "0 9 1 * *" } }),
			`${line(CREATE)}\n\nAnd more.`,
			"I would end with <!-- schedule",
		];
		const chat = await w.chat(place, "Ask", await w.scripted("Wrong", answers));
		for (const n of answers.keys()) {
			await w.send(chat, "please");
			await answered(w, sent, n + 1);
		}
		assert.deepEqual(await cards(w), []);
		const past = await w.chat(
			place,
			"Past",
			await w.scripted("Past", [line({ ...CREATE, when: { date: "2026-01-01", at: "09:00" } })]),
		);
		await w.send(past, "please");
		const [card] = await cardsAre(w, 1);
		await assert.rejects(w.confirm(card!.request), /This time is past/);
	} finally {
		await w.close();
	}
});

it("leaves the agents of runs, subagents and scheduled chats alone", async () => {
	const { patch, sent } = logged();
	const w = await scheduled({ script: [line(CREATE)], product: [patch] });
	try {
		const place = await w.project("Shop");
		taskIn(w);
		await w.start("one", "One", ['await agent("say something");'], "task", place);
		await answered(w, sent, 1);
		assert.doesNotMatch(sent()[0]!.last, /<schedules>/);

		const id = await w.add(place, { name: "Say hello" });
		await w.reach(id);
		await w.startsAre(id, (starts) => starts[0]?.how === "done");
		await answered(w, sent, 2);
		assert.doesNotMatch(sent()[1]!.last, /<schedules>/);
		assert.deepEqual(await cards(w), []);

		const spawn =
			'return await tools.pi__subagents__tools__spawn({ name: "Helper", task: "say something", wait: true });';
		const model = await w.scripted("Boss", [callAnswer("codemode", { code: spawn }), line(CREATE)]);
		const chat = await w.chat(place, "Boss", model);
		const before = sent().length;
		await w.send(chat, "ask a helper");
		await answered(w, sent, before + 3);
		const its = sent().slice(before);
		const [main] = its;
		const helpers = its.filter(({ conversation }) => conversation !== main!.conversation);
		assert.ok(helpers.length > 0, "a helper ran");
		for (const { last } of helpers) assert.doesNotMatch(last, /<schedules>/);
		for (const { last } of its.filter(({ conversation }) => conversation === main!.conversation))
			assert.match(last, /<schedules>/);
		assert.equal((await cards(w)).length, 1);
	} finally {
		await w.close();
	}
});

it("answers without the hint when the server gives none in time, and asks again", async () => {
	const { patch, sent } = logged();
	const slow: Patch = [
		"server.ts",
		"hint: async (_args, ctx) => {",
		'hint: async (_args, ctx) => {\n\t\t\t\t\tprocess.env.NEEDS_YOU_HINTS += "x";\n\t\t\t\t\tif (process.env.NEEDS_YOU_SLOW) await new Promise((resolve) => setTimeout(resolve, 3_500));',
	];
	const w = await scheduled({ script: ["Hello."], product: [patch, slow] });
	try {
		process.env.NEEDS_YOU_SLOW = "1";
		const place = await w.project("Shop");
		const chat = await w.chat(place, "Ask");
		await w.send(chat as SessionId, "hello");
		await answered(w, sent, 1);
		assert.doesNotMatch(sent()[0]!.last, /<schedules>/);
		// An answer of three steps asks once, and waits for it once.
		process.env.NEEDS_YOU_HINTS = "";
		const step = callAnswer("codemode", { code: "return 1;" });
		const steps = await w.chat(place, "Steps", await w.scripted("Steps", [step, step, "Hello."]));
		const from = Date.now();
		await w.send(steps, "hello");
		while (sent().length < 4) await w.settle(50);
		assert.ok(Date.now() - from < 5_500, "one wait of two seconds");
		assert.equal(process.env.NEEDS_YOU_HINTS, "x");
		delete process.env.NEEDS_YOU_SLOW;
		await w.settle(3_500);
		await w.send(chat as SessionId, "hello again");
		await answered(w, sent, 5);
		assert.match(sent()[4]!.last, /<schedules>/);
	} finally {
		delete process.env.NEEDS_YOU_SLOW;
		await w.close();
	}
});
