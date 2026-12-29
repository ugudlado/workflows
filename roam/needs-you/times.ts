/// <reference lib="esnext.temporal" />
// When a schedule comes round, on the clock of its zone. Server only: not every browser has Temporal. After
// `schedule.ts` of PedroKlein's Routines (MIT, `vendor/routines/LICENSE`).

import { DAYS, type When } from "./when.ts";

/** `at` on `day`. A time that the clock jumps over is the jump itself; one that comes twice is the first of the two. */
function timeOn(day: Temporal.PlainDate, at: string, zone: string): number {
	const plain = day.toPlainDateTime(at);
	const time = plain.toZonedDateTime(zone);
	if (time.toPlainDateTime().equals(plain)) return time.epochMilliseconds;
	return time.getTimeZoneTransition("previous")!.epochMilliseconds;
}

const two = (n: number): string => String(n).padStart(2, "0");

/** The first time after `after`; none: it never comes again. */
export function nextAfter(when: When, zone: string, after: number): number | undefined {
	if ("date" in when) {
		const time = timeOn(Temporal.PlainDate.from(when.date, { overflow: "reject" }), when.at, zone);
		return time > after ? time : undefined;
	}
	const today = Temporal.Instant.fromEpochMilliseconds(after).toZonedDateTimeISO(zone).toPlainDate();
	const clocks =
		"days" in when
			? [when.at]
			: Array.from({ length: 24 / when.everyHours }, (_, at) => `${two(at * when.everyHours)}:00`);
	for (let days = 0; days <= 8; days++) {
		const day = today.add({ days });
		if ("days" in when && !when.days.includes(DAYS[day.dayOfWeek - 1]!)) continue;
		const time = clocks.map((at) => timeOn(day, at, zone)).find((one) => one > after);
		if (time !== undefined) return time;
	}
	return undefined;
}

export function nextTimes(when: When, zone: string, after: number, most: number): readonly number[] {
	const times: number[] = [];
	for (let last = after; times.length < most; last = times.at(-1)!) {
		const next = nextAfter(when, zone, last);
		if (next === undefined) break;
		times.push(next);
	}
	return times;
}

/** The last time that is not after `now`, from the due time `from` on. */
export function lastUntil(when: When, zone: string, from: number, now: number): number {
	// Only the newest one counts; after a long time away it is within the last week, or `from` itself.
	const start = Math.max(from, now - 8 * 86_400_000);
	let last = from;
	for (
		let next = nextAfter(when, zone, start - 1);
		next !== undefined && next <= now;
		next = nextAfter(when, zone, next)
	)
		last = next;
	return last;
}

/** What is wrong with `when` in `zone`, in words. */
export function whenProblem(when: When, zone: string): string | undefined {
	try {
		Temporal.Now.zonedDateTimeISO(zone);
	} catch {
		return `${zone} is no time zone.`;
	}
	try {
		nextAfter(when, zone, 0);
		return undefined;
	} catch {
		return "date" in when ? `${when.date} is no date.` : "This time cannot be read.";
	}
}

/** "Tuesday 2026-12-29 22:20", for an agent. */
export function clockWords(now: number, zone: string): string {
	const at = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone);
	return `${at.toLocaleString("en-GB", { weekday: "long" })} ${at.toPlainDate()} ${two(at.hour)}:${two(at.minute)}`;
}
