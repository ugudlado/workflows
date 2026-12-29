// The card in a chat, in Chrome: what stands on it is what is kept, "Change" opens the form filled in, "Not now" keeps
// nothing. The answers are a scripted model's.
import assert from "node:assert/strict";
import { it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { type Scheduled, scheduled } from "./schedules-world.ts";
import { KNOWS_FAUX, STANDARD_ON_FAUX, taskIn } from "./task-world.ts";

const line = (marker: object) => `You can confirm it below.\n\n<!-- schedule ${JSON.stringify(marker)} -->`;
const WHEN = { days: ["mon", "tue", "wed", "thu", "fri"], at: "09:00" };
const CARD = "[data-proposal]";
const button = (name: string, within = "main") =>
	`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((one) => one.textContent.trim() === ${JSON.stringify(name)})`;

const press = async (w: Scheduled, name: string, within = CARD) => {
	await w.until(`${button(name, within)}?.disabled === false`);
	await w.browser.evaluate(`${button(name, within)}.click()`);
};
const all = (w: Scheduled) => w.call(async (held, ctx) => until(held.schedules, () => true, ctx));
/** A chat of `place` whose agent answers with `marker`, open on the page with its card. */
const asked = async (w: Scheduled, place: Parameters<Scheduled["chat"]>[0], marker: object) => {
	const chat = await w.chat(place, "Ask", await w.scripted(`Model ${Date.now()}`, [line(marker)]));
	await w.send(chat, "please");
	await w.page.open(`/-/chat/${chat}?app=ugudlado.needsyou.home`);
	await w.until(`!!document.querySelector("${CARD}")`);
	return chat;
};
const card = (w: Scheduled) => w.browser.evaluate<string>(`document.querySelector("${CARD}").innerText`);

it("keeps what stands on it, for a task with the standard models", { timeout: 110_000 }, async () => {
	const w = await scheduled({ product: [KNOWS_FAUX, STANDARD_ON_FAUX], script: ["planned", "built"] });
	try {
		const place = await w.project("Shop");
		taskIn(w);
		const text = "Fix the slowest test and say why it was slow.";
		await asked(w, place, { do: "create", name: "Nightly speedup", kind: "task", text, when: WHEN });
		const words = await card(w);
		await w.seen("New: Nightly speedup, Weekdays at 09:00");
		for (const part of [text, "Shop", "Weekdays at 09:00", "The plan waits for your approval"])
			assert.ok(words.includes(part), `${part} in ${words}`);
		await press(w, "Schedule it");
		await w.seen("Scheduled");
		const [made] = await all(w);
		assert.deepEqual(
			[made!.name, made!.kind, made!.text, made!.when, made!.place],
			[...["Nightly speedup", "task", text, WHEN, place]],
		);
		assert.equal(Object.keys(made!.models!.roles).length, 6);
		// Its models are ones a run can start with.
		await w.reach(made!.id);
		await w.startsAre(made!.id, (starts) => starts[0]?.how === "done");

		await asked(w, place, { do: "change", id: made!.id, when: { everyHours: 6 } });
		assert.match(await card(w), /Weekdays at 09:00[\s\S]*Every 6 hours/);
		await press(w, "Change it");
		await w.seen("Changed");
		assert.deepEqual((await w.schedule(made!.id)).when, { everyHours: 6 });

		await asked(w, place, { do: "delete", id: made!.id });
		await press(w, "Delete it");
		await w.seen("Deleted");
		assert.deepEqual(await all(w), []);
	} finally {
		await w.close();
	}
});

it("hands itself to the form, and keeps nothing when it is dropped", { timeout: 110_000 }, async () => {
	const w = await scheduled();
	try {
		const place = await w.project("Shop");
		const marker = { do: "create", name: "Check them", kind: "chat", text: "Check the dependencies.", when: WHEN };
		await asked(w, place, marker);
		await press(w, "Not now");
		await w.seen("Not scheduled");
		assert.deepEqual(await all(w), []);

		// Without a project nothing is pushed, and the card does not say otherwise.
		await asked(w, w.pi, { ...marker, kind: "task" });
		await w.until(`document.querySelector("${CARD}").innerText.includes("Nothing is pushed.")`);
		assert.doesNotMatch(await card(w), /pull request/);
		await press(w, "Not now");
		await w.seen("Not scheduled");

		await asked(w, place, marker);
		// What is being written in New thread gives way to the card, and comes back.
		const row = `[...document.querySelectorAll("main nav button, main button")].find((one) => one.textContent.includes("Asks you"))`;
		await w.browser.click('[aria-label="New thread"]');
		await w.until(`!!document.querySelector("main textarea")`);
		await w.browser.type("main textarea", "Half a task");
		await w.browser.evaluate(`${row}.click()`);
		await w.until(`!!document.querySelector("${CARD}")`);
		await press(w, "Change");
		await w.until(`document.querySelector("main textarea")?.value === "Check the dependencies."`);
		assert.deepEqual(await all(w), []);
		await w.seen("What you were writing is kept.");
		await press(w, "Schedule chat", "main");
		await w.seen("Check them");
		const end = Date.now() + 10_000;
		while ((await all(w)).length === 0 && Date.now() < end) await w.settle(100);
		const [made] = await all(w);
		assert.deepEqual([made!.name, made!.kind, made!.when], ["Check them", "chat", WHEN]);
		await w.browser.click('[aria-label="New thread"]');
		await w.until(`document.querySelector("main textarea")?.value === "Half a task"`);
	} finally {
		await w.close();
	}
});
