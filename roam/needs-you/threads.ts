// The list: every run and every chat as a thread, those that need the person on top and each other one under its
// project. Pure; `thread-list.tsx` draws it.

import type { Ask } from "./asking.ts";
import { WORDS } from "./asks.ts";
import { asksIn, needsOf, type SentRuns, waits } from "./queue.ts";
import { nameOf, pauseOf, pullOf, TASK_STEPS } from "./steps.ts";
import type { RunRow } from "./vendor/thermoloop/extensions/roam/contract.ts";
import { askedOf, endOf, kindOf } from "./words.ts";

/** A start of a schedule, as far as the list goes. */
export type Scheduled = { readonly schedule: string; readonly due: number; readonly thread?: string | undefined };

/** The type of a run's own question. Any other request in a run's session is from one of its agents. */
export const RUN_QUESTION = "vzlentin.thermoloop.question";

export type Project = { readonly id: string; readonly name: string };

/** A session that is a direct child of a project, or of Pi. */
export type Chat = {
	readonly session: string;
	readonly place: string;
	readonly title: string;
	readonly mark: "needs-you" | "failed" | "working" | "unread" | "idle";
	readonly at: number;
};

export type Look = "plan" | "question" | "held" | "chat" | "working" | "paused" | "done" | "failed" | "stopped";

/** Whether it goes on without the person. */
const goesOn = ({ look }: { readonly look: Look }): boolean => look === "working" || look === "paused";

export type Thread = {
	/** Its address: the run's key, or `chat/<session>`. */
	readonly key: string;
	readonly kind: "task" | "chat";
	readonly place: string;
	readonly title: string;
	/** Its status in words; "": none. */
	readonly says: string;
	readonly at: number;
	readonly look: Look;
	/** A new answer that was not read. */
	readonly unread?: boolean;
	/** A schedule started it. */
	readonly scheduled?: boolean;
	/** Its schedule has a newer one: it shows only while it works, needs the person, is open or is searched for. */
	readonly older?: boolean;
};

export type Group = {
	readonly place: string;
	readonly name: string;
	/** Its threads that need nobody: working first, then the newest. */
	readonly threads: readonly Thread[];
	/** How many of its threads stand under "Needs you". */
	readonly need: number;
};

export type Work = {
	readonly needs: readonly Thread[];
	/** The projects by name, then "No project" when it has threads. */
	readonly groups: readonly Group[];
};

/** How many threads of a project show besides those that work. */
export const MORE_THAN = 4;

export const chatKey = (session: string): string => `chat/${session}`;

/** The sessions where an agent asks, apart from a run's own question. */
const askedBy = (asks: readonly Ask[]): ReadonlySet<string> =>
	new Set(asks.filter(({ type }) => type !== RUN_QUESTION).map(({ session }) => session));

/** When each asking session asked first. */
function firstAsks(asks: readonly Ask[]): ReadonlyMap<string, number> {
	const first = new Map<string, number>();
	for (const { session, at } of asks) first.set(session, Math.min(at, first.get(session) ?? at));
	return first;
}

/** Whether an agent of this run asks something that the run's page cannot answer. */
export const agentAsks = (row: RunRow, asks: readonly Ask[]): boolean => asksIn(row, askedBy(asks));

const STEPS = TASK_STEPS.filter(([id]) => id !== "check-answer");

/** What a run that goes on does, as "Build · 4 of 7". */
function doing(row: RunRow): string {
	const { workflow, phase = "", waitsFor } = row;
	if (waitsFor !== undefined) return `Waits for ${waitsFor}`;
	const pause = pauseOf(row);
	if (pause !== undefined) return `${nameOf(workflow, phase)} · waits for ${pause}`;
	if (phase === "prepare") return "Setting up";
	const at = workflow === WORDS.workflow ? STEPS.findIndex(([id]) => id === phase) : -1;
	if (at >= 0) return `${STEPS[at]![1]} · ${at + 1} of ${STEPS.length}`;
	return nameOf(workflow, phase) || "Working";
}

/** How a run that ended, ended: its pull request, or where it failed. */
function cameTo(row: RunRow): { readonly says: string; readonly look: Look } {
	const { word, semantic } = endOf(row.state, row.short);
	if (word === "Stopped") return { says: word, look: "stopped" };
	if (row.state === "failed" || row.short === "blocked") {
		const step = nameOf(row.workflow, row.phase ?? "");
		return { says: step === "" ? word : `Failed at ${step}`, look: "failed" };
	}
	const pull =
		row.lands?.findLast((land) => land.pull !== undefined)?.pull ??
		pullOf(row.workflow, (row.says ?? "").split("\n"));
	const number = /\/pull\/(\d+)$/.exec(pull ?? "")?.[1];
	return {
		says: number === undefined ? word : `Draft PR #${number}`,
		look: semantic === "positive" ? "done" : "stopped",
	};
}

const ended = ({ state }: RunRow): boolean => state === "completed" || state === "failed" || state === "stopped";

function taskOf(row: RunRow, place: string, needs: boolean, asked: boolean, sent: string | undefined): Thread {
	const task = { key: row.key, kind: "task" as const, place, title: row.title, at: row.startedAt };
	if (needs) {
		// The run's own question says what it asks; else it is an agent of the run that asks.
		if (waits(row)) {
			const look = row.held === true ? "held" : kindOf(row) === "plan" ? "plan" : "question";
			return { ...task, says: look === "question" ? "Asks you" : askedOf(row), look };
		}
		if (asked) return { ...task, says: "Asks you", look: "question" };
	}
	if (ended(row)) return { ...task, ...cameTo(row), at: row.endedAt ?? row.startedAt };
	// What was just answered shows until the list knows it.
	const paused = sent === undefined && pauseOf(row) !== undefined;
	return { ...task, says: sent ?? doing(row), look: paused ? "paused" : "working" };
}

const CHAT_SAYS: Partial<Record<Chat["mark"], string>> = { working: "Working", failed: "Failed", unread: "New answer" };
const CHAT_LOOK: Partial<Record<Chat["mark"], Look>> = { working: "working", failed: "failed" };

function chatOf(chat: Chat, asked: number | undefined): Thread {
	const { session, place, title, mark } = chat;
	return {
		key: chatKey(session),
		kind: "chat",
		place,
		title,
		...(asked === undefined
			? { says: CHAT_SAYS[mark] ?? "", at: chat.at, look: CHAT_LOOK[mark] ?? "chat", unread: mark === "unread" }
			: { says: "Asks you", at: asked, look: "chat" }),
	};
}

export function workOf(input: {
	/** Pi's own workspace: "No project". */
	readonly pi: string;
	readonly projects: readonly Project[];
	readonly chats: readonly Chat[];
	readonly runs: readonly RunRow[];
	readonly asks: readonly Ask[];
	/** The answers given here that the list may not say yet. */
	readonly sent: SentRuns;
	/** The starts of the schedules, and the ids of those that are still there. */
	readonly starts?: readonly Scheduled[];
	readonly schedules?: readonly { readonly id: string }[];
}): Work {
	const { pi, projects, chats, runs, asks, sent, starts = [], schedules = [] } = input;
	const known = new Set(projects.map(({ id }) => id));
	const asked = askedBy(asks);
	const first = firstAsks(asks);
	const needy = needsOf(runs, sent, asked);
	const taskNeeds = needy.map((row) => taskOf(row, placeOf(row), true, asksIn(row, asked), sent[row.key]?.label));
	function placeOf({ place }: RunRow): string {
		return place !== undefined && known.has(place) ? place : pi;
	}
	const chatNeeds = chats
		.filter(({ session }) => first.has(session))
		.map((chat) => chatOf(chat, first.get(chat.session)))
		.toSorted((a, b) => a.at - b.at);
	const all = [
		...taskNeeds,
		...chatNeeds,
		...runs
			.filter((row) => !needy.includes(row))
			.map((row) => taskOf(row, placeOf(row), false, false, sent[row.key]?.label)),
		...chats.filter(({ session }) => !first.has(session)).map((chat) => chatOf(chat, undefined)),
	];
	const marked = scheduledOf(all, starts, new Set(schedules.map(({ id }) => id)));
	const needs = marked.slice(0, taskNeeds.length + chatNeeds.length);
	const rest = marked.slice(needs.length).toSorted((a, b) => Number(goesOn(b)) - Number(goesOn(a)) || b.at - a.at);
	const groupOf = (place: string, name: string): Group => ({
		place,
		name,
		threads: rest.filter((thread) => thread.place === place),
		need: needs.filter((thread) => thread.place === place).length,
	});
	const none = groupOf(pi, "No project");
	return {
		needs,
		groups: [
			...projects.toSorted((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => groupOf(id, name)),
			...(none.threads.length + none.need > 0 ? [none] : []),
		],
	};
}

/**
 * Marks the threads that a schedule started, and of each schedule that is still there all but the newest as older.
 * Those of a deleted schedule have no page of their own, so they all stay.
 */
function scheduledOf(threads: readonly Thread[], starts: readonly Scheduled[], there: ReadonlySet<string>): Thread[] {
	const its = new Map(starts.flatMap((start) => (start.thread === undefined ? [] : [[start.thread, start]])));
	const newest = new Map<string, number>();
	for (const { key } of threads) {
		const start = its.get(key);
		if (start !== undefined) newest.set(start.schedule, Math.max(start.due, newest.get(start.schedule) ?? 0));
	}
	return threads.map((thread) => {
		const start = its.get(thread.key);
		if (start === undefined) return thread;
		const older = there.has(start.schedule) && start.due < newest.get(start.schedule)!;
		return { ...thread, scheduled: true, ...(older ? { older } : {}) };
	});
}

/** The threads of a project that show: those that work and four more, and the open one; `all`: every one. */
export function shownOf(group: Group, all: boolean, open: string): readonly Thread[] {
	if (all) return group.threads;
	const most = group.threads.filter(goesOn).length + MORE_THAN;
	return group.threads.filter((thread, at) => at < most || thread.key === open);
}

/**
 * How many "Needs you" lists, without the projects' chats, for Home: the runs that need the person, and each other
 * session that asks and is no run's.
 */
export function countOf(runs: readonly RunRow[], asks: readonly Ask[]): number {
	const ofRuns = new Set(runs.flatMap((row) => [row.session, ...(row.lands ?? []).map((land) => land.session)]));
	const chats = new Set<string>(asks.map(({ session }) => session).filter((session) => !ofRuns.has(session as never)));
	return needsOf(runs, {}, askedBy(asks)).length + chats.size;
}

/** How many of "Recent" show before "Show more", and how many more each press adds. */
export const RECENT = 20;

export type Shape = {
	readonly group: "none" | "project";
	/** The picked projects, and Pi for "No project"; none: all. */
	readonly filter: ReadonlySet<string>;
	/** Words of the title; "": no search. */
	readonly search: string;
	readonly folded: ReadonlySet<string>;
	/** The projects that show all their threads. */
	readonly all: ReadonlySet<string>;
	/** How often "Show more" of "Recent" was pressed. */
	readonly pages: number;
	readonly open: string;
};

export type Listing = {
	readonly needs: readonly Thread[];
	/** How many need the person in a project that the filter leaves out. */
	readonly elsewhere: number;
	/** How many need the person and have not the words of the search. */
	readonly unfound: number;
	/** What a search found, as one list; none: no search. */
	readonly found: readonly Thread[] | undefined;
	/** Grouped by nothing: those that work, the others, and how many of these wait behind "Show more". */
	readonly working: readonly Thread[];
	readonly recent: readonly Thread[];
	readonly more: number;
	/** Grouped by project: each one's threads that show, and how many it holds back. */
	readonly groups: readonly { readonly group: Group; readonly shown: readonly Thread[]; readonly more: number }[];
	/** The list as it shows, from the top: what J and K go through. */
	readonly order: readonly Thread[];
};

const newest = (a: Thread, b: Thread): number => b.at - a.at;

/** The filter as it counts: a project that is gone drops out, and with none left all show. */
export const filterOf = (filter: ReadonlySet<string>, places: ReadonlySet<string>): ReadonlySet<string> =>
	new Set([...filter].filter((place) => places.has(place)));

export function listOf(work: Work, places: ReadonlySet<string>, shape: Shape): Listing {
	const { group, search, folded, all, pages, open } = shape;
	const filter = filterOf(shape.filter, places);
	const passes = ({ place }: { readonly place: string }) => filter.size === 0 || filter.has(place);
	const needs = work.needs.filter(passes);
	const none = { working: [], recent: [], more: 0, groups: [] };
	const base = { needs, elsewhere: work.needs.length - needs.length, unfound: 0, ...none, found: undefined };
	// A search finds every one.
	const every = work.groups.filter(passes).flatMap((one) => one.threads);
	const shows = (thread: Thread) => !thread.older || goesOn(thread) || thread.key === open;
	const rest = every.filter(shows);
	const byState = (threads: readonly Thread[]) => ({
		working: threads.filter(goesOn).toSorted(newest),
		others: threads.filter((thread) => !goesOn(thread)).toSorted(newest),
	});
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length > 0) {
		const { working, others } = byState(every);
		const found = [...needs, ...working, ...others].filter(({ title }) =>
			words.every((word) => title.toLowerCase().includes(word)),
		);
		const unfound = needs.filter((one) => !found.includes(one)).length;
		return { ...base, needs: [], unfound, found, order: found };
	}
	if (group === "project") {
		const groups = work.groups.filter(passes).map((group) => {
			const one = { ...group, threads: group.threads.filter(shows) };
			const within = shownOf(one, all.has(one.place), open);
			// A folded project still shows the open thread.
			const shown = folded.has(one.place) ? within.filter(({ key }) => key === open) : within;
			return { group: one, shown, more: one.threads.length - shownOf(one, false, open).length };
		});
		return { ...base, groups, order: [...needs, ...groups.flatMap((one) => one.shown)] };
	}
	const { working, others } = byState(rest);
	const most = RECENT * (pages + 1);
	const recent = others.filter((thread, at) => at < most || thread.key === open);
	return { ...base, working, recent, more: others.length - recent.length, order: [...needs, ...working, ...recent] };
}
