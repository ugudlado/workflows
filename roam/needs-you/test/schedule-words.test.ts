// The words of the schedules (DESIGN.md, criteria 2, 3 and 8) and the when of the form. Pure.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	formOf,
	fullWords,
	lastWords,
	lateWords,
	rowWords,
	runOff,
	sorted,
	startWords,
	stoppedWords,
	whenForm,
	whenOf,
} from "../schedule-words.ts";
import type { Schedule, Start } from "../schedules.ts";
import type { When } from "../when.ts";

const ZONE = "Asia/Kolkata";
/** Tue 29 Dec 2026, 12:00 in Kolkata. */
const NOW = Date.parse("2026-12-29T06:30:00Z");
const HOUR = 3_600_000;

const schedule = (name: string, next: number | undefined, more: Partial<Schedule> = {}): Schedule =>
	({
		id: name,
		revision: 1,
		name,
		kind: "chat",
		place: "p",
		text: name,
		when: { everyHours: 6 },
		zone: ZONE,
		on: next !== undefined,
		next: next === undefined ? [] : [next],
		...more,
	}) as Schedule;
const start = (state: Start["state"], how?: Start["how"], more: Partial<Start> = {}): Start =>
	({ start: "s", schedule: "a", due: NOW, byHand: false, state, ...(how ? { how } : {}), ...more }) as Start;

describe("the words of a start", () => {
	it("says each state", () => {
		assert.deepEqual(
			(
				[
					["waiting", undefined],
					["open", "works"],
					["open", "asks"],
					["open", "unread"],
					["ended", "done"],
					["ended", "failed"],
					["ended", "stopped"],
					["ended", "gone"],
					["missed", undefined],
					["skipped", "asks"],
					["skipped", "works"],
					["skipped", undefined],
					["skipped", "unread"],
				] as const
			).map(([state, how]) => startWords(start(state, how)).words),
			[
				"Waits for its turn",
				"Working",
				"Waits for you",
				"The last thread cannot be read",
				"Done",
				"Failed",
				"Stopped",
				"Its thread was deleted",
				"Missed: the server was off or busy for more than a day",
				"Skipped: the last one waits for you",
				"Skipped: the last one still works",
				"Skipped: the last one still works",
				"Skipped: the last one could not be read",
			],
		);
		assert.equal(startWords(start("ended", "failed", { why: "No model." })).words, "Failed: No model.");
	});

	it("says how late, only past ten minutes", () => {
		const after = (ms: number) => lateWords(start("ended", "done", { startedAt: (NOW + ms) as Start["due"] }));
		assert.equal(after(10 * 60_000), undefined);
		assert.equal(after(11 * 60_000), "11 min late");
		assert.equal(after(2 * HOUR), "2 h late");
		assert.equal(after(72 * HOUR), "3 d late");
		assert.equal(lateWords(start("waiting")), undefined);
	});

	it("says why one stopped by itself, with the last failure", () => {
		const failed = schedule("a", undefined, { stopped: "failures" });
		assert.equal(
			stoppedWords(failed, [start("ended", "failed", { why: "No model." })])?.words,
			"Stopped by itself: failed 3 times. No model",
		);
		assert.equal(
			stoppedWords(schedule("a", undefined, { stopped: "once" }), [])?.words,
			"Done: its one time is over",
		);
		assert.equal(
			stoppedWords(schedule("a", undefined, { stopped: "place" }), [])?.words,
			"Stopped by itself: its project is gone",
		);
		assert.match(stoppedWords(schedule("a", undefined, { stopped: "owner" }), [])!.words, /no owner any more$/);
		assert.equal(stoppedWords(schedule("a", NOW), []), undefined);
		assert.equal(lastWords(schedule("a", NOW), []).words, "Not started yet");
		assert.equal(lastWords(schedule("a", NOW), [start("open", "asks")]).words, "Waits for you");
		assert.equal(lastWords(failed, [start("open", "asks")]).words, "Stopped by itself: failed 3 times");
	});

	it("turns Run now off while a start waits or is open, and says why", () => {
		assert.equal(runOff([start("ended", "done"), start("skipped", "asks")]), undefined);
		assert.equal(runOff([start("waiting")]), "Run now is off: one start waits for its turn.");
		assert.equal(runOff([start("open", "asks")]), "Run now is off: the last one waits for you.");
		assert.equal(runOff([start("open", "works")]), "Run now is off: the last one still works.");
		assert.equal(runOff([start("open", "unread")]), "Run now is off: the last one cannot be read.");
	});
});

describe("the schedules", () => {
	it("sorts by the next time, those that are off last", () => {
		const got = sorted([schedule("off", undefined), schedule("late", NOW + 2), schedule("soon", NOW + 1)]);
		assert.deepEqual(
			got.map(({ name }) => name),
			["soon", "late", "off"],
		);
	});

	it("says on the row the next time, or how many stopped", () => {
		assert.equal(rowWords([], NOW).words, "");
		assert.equal(rowWords([schedule("a", NOW + 22 * HOUR)], NOW).words, "Next tomorrow 10:00");
		assert.equal(rowWords([schedule("a", NOW + HOUR)], NOW).words, "Next today 13:00");
		assert.equal(rowWords([schedule("a", undefined, { stopped: "once" })], NOW).words, "");
		const got = rowWords([schedule("a", undefined, { stopped: "failures" }), schedule("b", NOW)], NOW);
		assert.deepEqual(got, { words: "1 stopped", tone: "bad" });
	});

	it("writes a time with all of it", () => {
		assert.equal(fullWords(NOW, ZONE), "Tue 29 Dec 2026, 12:00 (Asia/Kolkata)");
	});
});

describe("the when of the form", () => {
	it("is none while something is missing", () => {
		const form = whenForm(NOW);
		assert.deepEqual(whenOf(form), { days: ["mon", "tue", "wed", "thu", "fri"], at: "09:00" });
		assert.equal(whenOf({ ...form, days: [] }), undefined);
		assert.equal(whenOf({ ...form, at: "" }), undefined);
		assert.equal(whenOf({ ...form, repeat: "once", date: "" }), undefined);
		assert.deepEqual(whenOf({ ...form, repeat: "hours", at: "" }), { everyHours: 6 });
	});

	it("fills the form from a when", () => {
		for (const when of [
			{ date: "2026-12-30", at: "15:00" },
			{ days: ["sat"], at: "07:30" },
			{ everyHours: 2 },
		] as When[])
			assert.deepEqual(whenOf(formOf(when, NOW)), when);
	});
});
