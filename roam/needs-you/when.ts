// When a schedule starts, its check and its words. Pure, for the page, the server and the worker; `times.ts` works out
// the times.

import { arr, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];
/** Hours that part a day evenly, so that the times are the same each day. */
export const HOURS = [1, 2, 3, 4, 6, 8, 12] as const;

const At = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });

/** Once; on days of the week; or every few hours, counted from midnight. */
export const When = union([
	obj({ date: str({ pattern: "^20[0-9]{2}-[01][0-9]-[0-3][0-9]$" }), at: At }),
	obj({ days: arr(oneOf(...DAYS), { min: 1, max: 7 }), at: At }),
	obj({ everyHours: oneOf(...HOURS) }),
]);
export type When = Static<typeof When>;

/** The days in the order of the week, each once: two ways to say the same days are one. */
export const inOrder = (when: When): When =>
	"days" in when ? { days: DAYS.filter((day) => when.days.includes(day)), at: when.at } : when;

const NAMES: Record<Day, string> = {
	mon: "Mondays",
	tue: "Tuesdays",
	wed: "Wednesdays",
	thu: "Thursdays",
	fri: "Fridays",
	sat: "Saturdays",
	sun: "Sundays",
};
export const shortDay = (day: Day): string => NAMES[day].slice(0, 3);

function daysInWords(days: readonly Day[]): string {
	const key = DAYS.filter((day) => days.includes(day)).join();
	if (key === DAYS.join()) return "Every day";
	if (key === "mon,tue,wed,thu,fri") return "Weekdays";
	if (key === "sat,sun") return "Weekends";
	if (days.length === 1) return NAMES[days[0]!];
	return DAYS.filter((day) => days.includes(day))
		.map(shortDay)
		.join(", ");
}

const dateOf = (at: number, zone: string, options: Intl.DateTimeFormatOptions): string =>
	new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options }).format(at).replace(",", "");
const dayKey = (at: number, zone: string): string =>
	new Intl.DateTimeFormat("en-CA", { timeZone: zone, dateStyle: "short" }).format(at);

/** "Weekdays at 09:00". */
export function whenWords(when: When): string {
	if ("everyHours" in when) return when.everyHours === 1 ? "Every hour" : `Every ${when.everyHours} hours`;
	if ("days" in when) return `${daysInWords(when.days)} at ${when.at}`;
	const day = dateOf(Date.parse(`${when.date}T00:00Z`), "UTC", { weekday: "short", day: "numeric", month: "short" });
	return `Once, ${day} at ${when.at}`;
}

/** "29 Dec", in the name of a chat. */
export const dayWords = (at: number, zone: string): string => dateOf(at, zone, { day: "numeric", month: "short" });

const DAY_MS = 86_400_000;

/** A time as a person says it in its zone: "Today 18:00", "Tomorrow 09:00", "Wed 30 Dec 09:00". */
export function timeWords(at: number, zone: string, now: number): string {
	const clock = dateOf(at, zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
	const key = dayKey(at, zone);
	if (key === dayKey(now, zone)) return `Today ${clock}`;
	if (key === dayKey(now + DAY_MS, zone)) return `Tomorrow ${clock}`;
	const year = key.slice(0, 4) === dayKey(now, zone).slice(0, 4) ? {} : ({ year: "numeric" } as const);
	return `${dateOf(at, zone, { weekday: "short", day: "numeric", month: "short", ...year })} ${clock}`;
}

/** The longest name; the names stand in the hint of later messages, so they hold no line and no mark-up. */
export const NAME_CHARS = 80;
const PLAIN = "[^<>\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]*";
export const Name = str({
	min: 1,
	max: NAME_CHARS,
	pattern: `^${PLAIN}[^\\s<>\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]${PLAIN}$`,
});

/** The name of a schedule that a person wrote only a text for: its first sentence. */
export function nameOf(text: string): string {
	const first = text.trim().split(/[.!?]\s|\n/)[0]!;
	const clean = first
		.replace(/[<>\p{Cc}\u2028\u2029]/gu, " ")
		.replace(/\s+/g, " ")
		.replace(/[.!?]$/, "")
		.trim();
	if (clean === "") return "Schedule";
	return clean.length <= 60 ? clean : `${clean.slice(0, 59).trimEnd()}…`;
}
