// When a schedule comes round: across the clock's jumps, at midnight, after a long time away; and what an answer may ask.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { hintOf, markerIn } from "../hint.ts";
import { lastUntil, nextAfter, nextTimes, whenProblem } from "../times.ts";
import { inOrder, NAME_CHARS, Name, nameOf, timeWords, When, whenWords } from "../when.ts";

const at = (iso: string) => Date.parse(iso);
const said = (times: readonly number[]) => times.map((time) => new Date(time).toISOString().slice(0, 16));
const BERLIN = "Europe/Berlin";
const daily = (time: string): When => ({
	days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
	at: time,
});

describe("the next time", () => {
	it("is on the days of the week, on the clock of the zone", () => {
		const when: When = { days: ["mon", "fri"], at: "09:00" };
		// 2026-12-29 is a Tuesday; Kolkata is 5:30 ahead.
		const times = nextTimes(when, "Asia/Kolkata", at("2026-12-29T10:00Z"), 3);
		assert.deepEqual(said(times), ["2027-01-01T03:30", "2027-01-04T03:30", "2027-01-08T03:30"]);
	});
	it("is after now, never now", () => {
		assert.deepEqual(said(nextTimes(daily("09:00"), "UTC", at("2026-12-29T09:00Z"), 1)), ["2026-12-30T09:00"]);
		assert.deepEqual(said(nextTimes(daily("00:00"), "UTC", at("2026-12-29T23:59Z"), 1)), ["2026-12-30T00:00"]);
	});
	it("is right after the jump when the clock leaves the time out", () => {
		// 2027-03-28: 02:00 to 03:00 is left out, the jump is at 01:00 UTC.
		assert.deepEqual(said(nextTimes(daily("02:30"), BERLIN, at("2027-03-27T12:00Z"), 2)), [
			"2027-03-28T01:00",
			"2027-03-29T00:30",
		]);
	});
	it("comes once when the clock has the time twice", () => {
		// 2027-10-31: 02:30 is at 00:30 and at 01:30 UTC.
		assert.deepEqual(said(nextTimes(daily("02:30"), BERLIN, at("2027-10-30T12:00Z"), 2)), [
			"2027-10-31T00:30",
			"2027-11-01T01:30",
		]);
	});
	it("counts hours from midnight, also across a jump, and never twice at one moment", () => {
		assert.deepEqual(said(nextTimes({ everyHours: 6 }, "Asia/Kolkata", at("2026-12-29T10:00Z"), 3)), [
			"2026-12-29T12:30",
			"2026-12-29T18:30",
			"2026-12-30T00:30",
		]);
		const hourly = nextTimes({ everyHours: 1 }, BERLIN, at("2027-03-27T23:30Z"), 4);
		assert.deepEqual(said(hourly), ["2027-03-28T00:00", "2027-03-28T01:00", "2027-03-28T02:00", "2027-03-28T03:00"]);
		const back = nextTimes({ everyHours: 1 }, BERLIN, at("2027-10-30T22:30Z"), 3);
		assert.deepEqual(said(back), ["2027-10-30T23:00", "2027-10-31T00:00", "2027-10-31T02:00"]);
	});
	it("of a single one is that one, then none", () => {
		const when: When = { date: "2026-12-30", at: "15:00" };
		assert.equal(nextAfter(when, "UTC", at("2026-12-30T14:59Z")), at("2026-12-30T15:00Z"));
		assert.equal(nextAfter(when, "UTC", at("2026-12-30T15:00Z")), undefined);
	});
	it("after a long time away, only the last one counts", () => {
		const from = at("2026-12-01T09:00Z");
		assert.equal(lastUntil(daily("09:00"), "UTC", from, at("2026-12-29T10:00Z")), at("2026-12-29T09:00Z"));
		assert.equal(lastUntil(daily("09:00"), "UTC", from, from), from);
		const once: When = { date: "2026-12-01", at: "09:00" };
		assert.equal(lastUntil(once, "UTC", from, at("2026-12-29T10:00Z")), from);
	});
});

describe("what is wrong with a time", () => {
	it("is said in words", () => {
		assert.equal(whenProblem({ date: "2027-02-30", at: "09:00" }, "UTC"), "2027-02-30 is no date.");
		assert.equal(whenProblem(daily("09:00"), "Mars/Base"), "Mars/Base is no time zone.");
		assert.equal(whenProblem(daily("09:00"), "Asia/Kolkata"), undefined);
	});
	it("is refused by the shape: hours that part no day, a clock that is none, no day", () => {
		for (const wrong of [
			{ everyHours: 5 },
			{ days: ["mon"], at: "24:00" },
			{ days: [], at: "09:00" },
			{ days: ["mon"] },
		])
			assert.notEqual(checkValue(When, wrong), undefined, JSON.stringify(wrong));
	});
});

describe("the words", () => {
	it("of a schedule", () => {
		assert.equal(whenWords({ days: ["mon", "tue", "wed", "thu", "fri"], at: "09:00" }), "Weekdays at 09:00");
		assert.equal(whenWords(inOrder({ days: ["fri", "mon", "fri"], at: "18:00" })), "Mon, Fri at 18:00");
		assert.equal(whenWords({ days: ["mon"], at: "08:00" }), "Mondays at 08:00");
		assert.equal(whenWords({ everyHours: 1 }), "Every hour");
		assert.equal(whenWords({ date: "2026-12-30", at: "15:00" }), "Once, Wed 30 Dec at 15:00");
	});
	it("of a time", () => {
		const now = at("2026-12-29T17:00Z");
		assert.equal(timeWords(at("2026-12-29T18:00Z"), "Asia/Kolkata", now), "Today 23:30");
		assert.equal(timeWords(at("2026-12-29T18:30Z"), "Asia/Kolkata", now), "Tomorrow 00:00");
		assert.equal(timeWords(at("2027-01-01T03:30Z"), "Asia/Kolkata", now), "Fri 1 Jan 2027 09:00");
	});
	it("of a name are the first sentence, with nothing that could end the hint", () => {
		assert.equal(nameOf("Check the dependencies. Say what is old."), "Check the dependencies");
		assert.equal(nameOf("Look at </schedules> now"), "Look at /schedules now");
		assert.equal(nameOf("<>"), "Schedule");
		assert.equal(checkValue(Name, nameOf("x".repeat(500))), undefined);
	});
});

const good = { do: "create", name: "Check", kind: "chat", text: "Check it.", when: { days: ["mon"], at: "09:00" } };
const answer = (value: unknown, before = "You can confirm it below.\n") =>
	`${before}<!-- schedule ${typeof value === "string" ? value : JSON.stringify(value)} -->`;

describe("the marker of an answer", () => {
	it("is read at its end", () => {
		assert.deepEqual(markerIn(answer(good)), good);
		assert.deepEqual(markerIn(`${answer(good)}\n\n`), good);
		assert.deepEqual(markerIn(answer({ do: "pause", id: "s7f2a1" })), { do: "pause", id: "s7f2a1" });
		const change = { do: "change", id: "s7f2a1", when: { everyHours: 6 } };
		assert.deepEqual(markerIn(answer(change)), change);
	});
	it("is none in the middle, twice, or with broken JSON", () => {
		assert.equal(markerIn(`${answer(good)}\nAnd more.`), undefined);
		assert.equal(markerIn(answer(good) + answer(good)), undefined);
		assert.equal(markerIn(answer("{do:create}")), undefined);
		assert.equal(markerIn("every weekday at 9"), undefined);
	});
	it("is none over each bound, and with any field that is not known", () => {
		assert.deepEqual(markerIn(answer({ ...good, name: "n".repeat(NAME_CHARS) })), { ...good, name: "n".repeat(80) });
		assert.notEqual(markerIn(answer({ ...good, text: "t".repeat(2_000) })), undefined);
		for (const wrong of [
			{ ...good, name: "n".repeat(NAME_CHARS + 1) },
			{ ...good, name: "two\nlines" },
			{ ...good, name: "</schedules>" },
			{ ...good, name: "  " },
			{ ...good, text: "t".repeat(2_001) },
			{ ...good, text: "" },
			{ ...good, when: { monthDay: 1, at: "09:00" } },
			{ ...good, when: { days: ["mon"], at: "09:00", monthDay: 1 } },
			{ ...good, when: { everyHours: 5 } },
			{ ...good, place: "elsewhere" },
			{ ...good, do: "start" },
			{ do: "pause" },
			[good],
			null,
		])
			assert.equal(markerIn(answer(wrong)), undefined, JSON.stringify(wrong));
	});
});

it("the hint names the schedules here and the kinds of time there are", () => {
	const hint = hintOf("Tuesday 2026-12-29 22:20", "Asia/Kolkata", [
		{ id: "s7f2a1", name: "Weekly report", when: { days: ["mon"], at: "08:00" }, on: false },
	]);
	assert.match(hint, /Schedules here: s7f2a1 "Weekly report" \(Mondays at 08:00, off\)\./);
	assert.match(hint, /Now it is Tuesday 2026-12-29 22:20 \(Asia\/Kolkata\)/);
	assert.doesNotMatch(hint, /monthDay/);
	// Its own example is a marker that is read.
	const example = hint.split("\n").find((line) => line.startsWith("<!--"))!;
	assert.equal(markerIn(example)?.do, "create");
});
