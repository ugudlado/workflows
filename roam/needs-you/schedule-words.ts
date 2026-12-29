// The words of the schedules on the page and on a card, and the when of the form before it is one. Pure.

import type { Schedule, Start } from "./schedules.ts";
import { type Day, timeWords, type When } from "./when.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Later than this after its time, a start says how late it was. */
const LATE_MS = 10 * MINUTE;

/** What the form holds: all three kinds at once, so that what was picked in one stays when another is looked at. */
export type WhenForm = {
	readonly repeat: "once" | "days" | "hours";
	readonly date: string;
	readonly at: string;
	readonly days: readonly Day[];
	readonly hours: number;
};

/** Weekdays at nine; a single one is tomorrow, as the device counts days. */
export const whenForm = (now: number): WhenForm => ({
	repeat: "days",
	date: new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(now + DAY),
	at: "09:00",
	days: ["mon", "tue", "wed", "thu", "fri"],
	hours: 6,
});

/** None: something is still missing. */
export function whenOf({ repeat, date, at, days, hours }: WhenForm): When | undefined {
	if (repeat === "hours") return { everyHours: hours as Extract<When, { everyHours: unknown }>["everyHours"] };
	if (at === "") return undefined;
	if (repeat === "once") return date === "" ? undefined : { date, at };
	return days.length === 0 ? undefined : { days: [...days], at };
}

export function formOf(when: When, now: number): WhenForm {
	const form = whenForm(now);
	if ("everyHours" in when) return { ...form, repeat: "hours", hours: when.everyHours };
	if ("days" in when) return { ...form, repeat: "days", days: when.days, at: when.at };
	return { ...form, repeat: "once", date: when.date, at: when.at };
}

/** A time with everything in it, for what a person confirms: "Wed 30 Dec 2026, 09:00 (Asia/Kolkata)". */
export function fullWords(at: number, zone: string): string {
	const part = (options: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options }).format(at).replaceAll(",", "");
	const day = part({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
	return `${day}, ${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} (${zone})`;
}

/** How a line reads: as any other, as good, as something to look at, as failed. */
export type Tone = "muted" | "good" | "warn" | "bad";
export type Line = { readonly words: string; readonly tone: Tone };

const line = (words: string, tone: Tone = "muted"): Line => ({ words, tone });

export function startWords({ state, how, why }: Start): Line {
	if (state === "waiting") return line("Waits for its turn");
	if (state === "missed") return line("Missed: the server was off or busy for more than a day", "warn");
	if (state === "skipped") {
		if (how === "asks") return line("Skipped: the last one waits for you", "warn");
		if (how === "unread") return line("Skipped: the last one could not be read", "warn");
		return line("Skipped: the last one still works", "warn");
	}
	if (state === "open") {
		if (how === "asks") return line("Waits for you", "warn");
		if (how === "unread") return line("The last thread cannot be read", "warn");
		return line("Working");
	}
	if (how === "failed") return line(why === undefined ? "Failed" : `Failed: ${why}`, "bad");
	if (how === "stopped") return line("Stopped");
	if (how === "gone") return line("Its thread was deleted");
	return line("Done", "good");
}

/** "2 h late"; none for one that began about on time. */
export function lateWords({ due, startedAt }: Start): string | undefined {
	const late = (startedAt ?? due) - due;
	if (late <= LATE_MS) return undefined;
	if (late < HOUR) return `${Math.floor(late / MINUTE)} min late`;
	return late < 2 * DAY ? `${Math.floor(late / HOUR)} h late` : `${Math.floor(late / DAY)} d late`;
}

/** Why one is off that the person did not turn off; `starts`: its own, the newest first. */
export function stoppedWords({ stopped }: Schedule, starts: readonly Start[]): Line | undefined {
	if (stopped === undefined) return undefined;
	if (stopped === "once") return line("Done: its one time is over");
	if (stopped === "place") return line("Stopped by itself: its project is gone", "bad");
	if (stopped === "owner") return line("Stopped by itself: the person who made it is no owner any more", "bad");
	const why = starts.find((start) => start.how === "failed")?.why;
	// What failed says it in its own words, with or without a full stop.
	const said = why === undefined ? "" : `. ${why.replace(/\.$/, "")}`;
	return line(`Stopped by itself: failed 3 times${said}`, "bad");
}

/** How the last one went, in the list of schedules. */
export function lastWords(schedule: Schedule, starts: readonly Start[]): Line {
	const stopped = stoppedWords(schedule, starts);
	if (stopped !== undefined) return stopped;
	return starts[0] === undefined ? line("Not started yet") : startWords(starts[0]);
}

/** Why "Run now" is off: one start at a time is open. */
export function runOff(starts: readonly Start[]): string | undefined {
	const live = starts.find(({ state }) => state === "waiting" || state === "open");
	if (live === undefined) return undefined;
	if (live.state === "waiting") return "Run now is off: one start waits for its turn.";
	if (live.how === "asks") return "Run now is off: the last one waits for you.";
	if (live.how === "unread") return "Run now is off: the last one cannot be read.";
	return "Run now is off: the last one still works.";
}

/** By the next time; those that are off after them, by name. */
export const sorted = (schedules: readonly Schedule[]): Schedule[] =>
	schedules.toSorted((a, b) => (a.next[0] ?? Infinity) - (b.next[0] ?? Infinity) || a.name.localeCompare(b.name));

/** What the row on top of the list says: how many stopped by themselves, else the next time. */
export function rowWords(schedules: readonly Schedule[], now: number): Line {
	const stopped = schedules.filter((one) => one.stopped !== undefined && one.stopped !== "once").length;
	if (stopped > 0) return line(`${stopped} stopped`, "bad");
	const [first] = sorted(schedules);
	const at = first?.next[0];
	if (first === undefined || at === undefined) return line("");
	return line(`Next ${timeWords(at, first.zone, now).replace(/^To/, "to")}`);
}
