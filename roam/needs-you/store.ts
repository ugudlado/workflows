// What is kept of the schedules and their starts. Each method is one transaction, so a stop in between leaves nothing
// half done. Server code only: who may call is decided where it is served to others.

import { isDeepStrictEqual } from "node:util";
import {
	arr,
	bool,
	eq,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	queries,
	query,
	type Static,
	str,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { now } from "./now.ts";
import { needsYouPlugin } from "./plugin.ts";
import type { ServerHost } from "./principal.ts";
import { Draft, type Kind, LIMITS, type StartHow, type StartState, Stopped, TaskModels } from "./schedules.ts";
import { lastUntil, nextAfter, whenProblem } from "./times.ts";
import { inOrder, When } from "./when.ts";

const DAY_MS = 86_400_000;

const ScheduleFields = {
	id: str(),
	revision: int(),
	name: str(),
	kind: str<Kind>(),
	place: WorkspaceId,
	text: str(),
	zone: str(),
	on: bool(),
	stopped: opt(str<Stopped>()),
	/** The next time that is due; none while it is off. */
	next: opt(int()),
	/** Who made or changed it last: it starts as that person. */
	person: PersonId,
	/** Failures in a row. */
	failures: int(),
	madeAt: int(),
	/** The press that made it, and the one that changed it last: neither is done twice. */
	madeKey: str(),
	key: str(),
};
const ScheduleRows = needsYouPlugin.table("schedules", {
	version: 1,
	columns: { ...ScheduleFields, when: json(When, { version: 1 }), models: opt(json(TaskModels, { version: 1 })) },
	key: ["id"],
});
export const Kept = obj({ ...ScheduleFields, when: When, models: opt(TaskModels) });
export type Kept = Static<typeof Kept>;

const StartFields = {
	start: str(),
	schedule: str(),
	due: int(),
	byHand: bool(),
	state: str<StartState>(),
	how: opt(str<StartHow>()),
	why: opt(str()),
	thread: opt(str()),
	startedAt: opt(int()),
	/** Since when it works, for the turn of the next one. */
	worksSince: opt(int()),
	/** When it was tried first. */
	triedAt: opt(int()),
	person: PersonId,
};
const StartRows = needsYouPlugin.table("starts", {
	version: 1,
	columns: StartFields,
	key: ["start"],
	indexes: {
		by_schedule: ["schedule", "due", "start"],
		by_state: ["state", "due", "start"],
		by_due: ["due", "start"],
	},
});
export const KeptStart = obj(StartFields);
export type KeptStart = Static<typeof KeptStart>;

const SettingRows = needsYouPlugin.table("settings", {
	version: 1,
	columns: { name: str(), value: str() },
	key: ["name"],
});

const Edit = { person: PersonId, zone: str(), key: str(), draft: Draft, models: opt(TaskModels) };
const Of = obj({ id: str() });

export const Store = needsYouPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		schedules: queries(Kept, { all: obj({}) }),
		/** The newest first. */
		starts: queries(KeptStart, { all: obj({}) }),
		all: method(obj({}), arr(Kept)),
		find: method(Of, union([Kept, nul()])),
		/** Makes one, once for each key. */
		add: method(obj({ ...Edit, place: WorkspaceId }), str()),
		change: method(obj({ ...Edit, id: str(), revision: int() })),
		turn: method(obj({ id: str(), on: bool() })),
		/** Turns it off with the reason, when nobody pressed. */
		stop: method(obj({ id: str(), why: Stopped })),
		/** One start by hand, once for each key. */
		run: method(obj({ id: str(), key: str(), person: PersonId })),
		remove: method(Of),
		zone: method(obj({}), union([str(), nul()])),
		setZone: method(obj({ zone: str() })),
		/** Writes a start for each schedule that is due, or why there is none, and moves its next time past now. */
		decide: method(obj({})),
		/** The starts that wait or are open, the oldest first. */
		live: method(obj({}), arr(KeptStart)),
		/** A start that waits is tried now; false: it was dropped in the meantime. */
		tried: method(obj({ start: str() }), bool()),
		/** Notes the thread of a start, before anything is sent to it. Answers the one it has: the first noted stays. */
		made: method(obj({ start: str(), thread: str() }), str()),
		/** How an open start is. */
		goes: method(obj({ start: str(), how: oneOf("works", "asks", "unread") })),
		/** A start that is over. The third failure in a row stops its schedule. */
		ended: method(obj({ start: str(), how: oneOf("done", "failed", "stopped", "gone"), why: opt(str()) })),
		isStarted: method(obj({ thread: str() }), bool()),
	},
});

const isLive = ({ state }: { readonly state: StartState }): boolean => state === "waiting" || state === "open";

/** The last characters of a time and of an id: enough, for the key is checked where it is used. */
const startId = (schedule: string, mark: string): string => `${schedule}-${mark}`;

export function serveStore(host: ServerHost): void {
	host.serve(Store, (_params, self) => {
		const schedules = self.table(ScheduleRows);
		const starts = self.table(StartRows);
		const settings = self.table(SettingRows);

		const known = async (tx: Tx, id: string): Promise<Kept> => {
			const row = await tx.get(schedules, { id });
			if (row === undefined) throw invalid("args", "This schedule is gone.");
			return row;
		};
		const everyOne = async (tx: Tx): Promise<Kept[]> => {
			const rows: Kept[] = [];
			for await (const row of tx.rows(schedules, query(ScheduleRows))) rows.push(row);
			return rows;
		};
		/** The starts of a schedule, the newest first. */
		const startsOf = async (tx: Tx, id: string): Promise<KeptStart[]> => {
			const rows: KeptStart[] = [];
			const newest = query(StartRows)
				.where((row) => eq(row.schedule, id))
				.orderBy((row) => row.due, "desc");
			for await (const row of tx.rows(starts, newest)) rows.push(row);
			return rows;
		};
		/** The next time of one that is turned on or saved; refuses what cannot be on. */
		const begin = async (tx: Tx, id: string | undefined, when: When, zone: string): Promise<number> => {
			const next = nextAfter(when, zone, now());
			if (next === undefined) throw invalid("args", "This time is past. Pick a later one.");
			const on = (await everyOne(tx)).filter((one) => one.on && one.id !== id);
			if (on.length >= LIMITS.on)
				throw invalid("args", `At most ${LIMITS.on} schedules can be on. Turn one off or delete it first.`);
			return next;
		};
		const prune = async (tx: Tx, id: string) => {
			for (const old of (await startsOf(tx, id)).slice(LIMITS.starts))
				if (!isLive(old)) tx.delete(starts, { start: old.start });
		};

		return {
			schedules: self.queries(
				schedules,
				{
					map: (row) => row,
					reads: [...(Object.keys(ScheduleFields) as (keyof typeof ScheduleFields)[]), "when", "models"],
				},
				{ all: (_args: Record<string, never>) => query(ScheduleRows) },
			),
			starts: self.queries(
				starts,
				{ map: (row) => row, reads: Object.keys(StartFields) as (keyof typeof StartFields)[] },
				// `by_due`.
				{ all: (_args: Record<string, never>) => query(StartRows).orderBy((row) => row.due, "desc") },
			),
			all: (_args, ctx) => self.tx(everyOne, ctx),
			find: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(schedules, { id })) ?? null, ctx),
			add: ({ person, zone, key, place, draft, models }, ctx) =>
				self.tx(async (tx) => {
					const same = (await everyOne(tx)).find((one) => one.madeKey === key);
					if (same !== undefined) return same.id;
					const { name, kind, text } = draft;
					const when = inOrder(draft.when);
					const problem = whenProblem(when, zone);
					if (problem !== undefined) throw invalid("args", problem);
					// The id stands in hints and in the keys of runs: short, from the key, and none that is taken.
					const hex = key.replaceAll("-", "");
					let id = `s${hex.slice(-6)}`;
					for (let more = 7; (await tx.get(schedules, { id })) !== undefined; more++) id = `s${hex.slice(-more)}`;
					const next = await begin(tx, id, when, zone);
					tx.put(schedules, {
						...{ id, revision: 1, name, kind, place, text, when, zone, on: true, next, person, failures: 0 },
						...{ madeAt: now(), madeKey: key, key },
						...(models === undefined ? {} : { models }),
					});
					return id;
				}, ctx),
			change: ({ id, revision, person, zone, key, draft, models: asked }, ctx) =>
				self.tx(async (tx) => {
					const row = await known(tx, id);
					if (row.key === key) return null;
					if (row.revision !== revision) {
						// The same change again: the answer to the first one was lost.
						const { name, kind, text, models } = row;
						const now = { name, kind, text, models, when: row.when, zone: row.zone };
						if (isDeepStrictEqual(now, { ...draft, models: asked, when: inOrder(draft.when), zone })) return null;
						throw invalid("args", "This schedule was changed in the meantime. Cancel, and open it again.");
					}
					const { stopped: _stopped, next: _next, models: _models, ...rest } = row;
					const when = inOrder(draft.when);
					// One that is off stays off, unless it stopped by itself: then the change is what it waited for.
					const on = row.on || row.stopped !== undefined;
					const problem = whenProblem(when, zone);
					if (problem !== undefined) throw invalid("args", problem);
					const next = on ? await begin(tx, id, when, zone) : undefined;
					tx.put(schedules, {
						...{ ...rest, ...draft, when, zone, on, person, key, revision: revision + 1, failures: 0 },
						...(next === undefined ? {} : { next }),
						...(asked === undefined ? {} : { models: asked }),
					});
					return null;
				}, ctx),
			turn: ({ id, on }, ctx) =>
				self.tx(async (tx) => {
					const row = await known(tx, id);
					// What still waits for its turn does not start after the switch.
					if (!on)
						for (const one of await startsOf(tx, id))
							if (one.state === "waiting" && one.triedAt === undefined && !one.byHand)
								tx.delete(starts, { start: one.start });
					if (row.on === on) return null;
					const { stopped: _stopped, next: _next, ...rest } = row;
					tx.put(schedules, {
						...rest,
						on,
						failures: 0,
						...(on ? { next: await begin(tx, id, row.when, row.zone) } : {}),
					});
					return null;
				}, ctx),
			stop: ({ id, why }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(schedules, { id });
					if (row === undefined) return null;
					const { next: _next, ...rest } = row;
					tx.put(schedules, { ...rest, on: false, stopped: why });
					return null;
				}, ctx),
			run: ({ id, key, person }, ctx) =>
				self.tx(async (tx) => {
					await known(tx, id);
					const start = startId(id, key.replaceAll("-", "").slice(-12));
					if ((await tx.get(starts, { start })) !== undefined) return null;
					if ((await startsOf(tx, id)).some(isLive))
						throw invalid("args", "Its last thread is still open. Only one can be open at a time.");
					tx.put(starts, {
						...{ start, schedule: id, due: now(), byHand: true, state: "waiting", person },
					});
					await prune(tx, id);
					return null;
				}, ctx),
			remove: ({ id }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(schedules, { id });
					// Its threads stay, and stay known as scheduled ones.
					for (const one of await startsOf(tx, id))
						if (one.triedAt === undefined) tx.delete(starts, { start: one.start });
					return null;
				}, ctx),
			zone: (_args, ctx) => self.tx(async (tx) => (await tx.get(settings, { name: "zone" }))?.value ?? null, ctx),
			setZone: ({ zone }, ctx) =>
				self.tx(async (tx) => {
					tx.put(settings, { name: "zone", value: zone });
					return null;
				}, ctx),
			decide: (_args, ctx) =>
				self.tx(async (tx) => {
					const at = now();
					// What waited too long holds back no new one. `by_state`.
					const waiting = query(StartRows).where((row) => eq(row.state, "waiting"));
					const late: KeptStart[] = [];
					for await (const row of tx.rows(starts, waiting)) if (at - row.due > DAY_MS) late.push(row);
					// One that was tried may have a thread already: it goes on, with the same key.
					const missed = late.filter(({ triedAt }) => triedAt === undefined);
					for (const row of missed) tx.update(starts, { start: row.start }, { state: "missed" });
					for (const row of await everyOne(tx)) {
						const { next, ...rest } = row;
						if (!row.on || next === undefined || next > at) continue;
						let due: number;
						let after: number | undefined;
						try {
							due = lastUntil(row.when, row.zone, next, at);
							after = nextAfter(row.when, row.zone, at);
						} catch {
							// One time that cannot be worked out (a zone that is gone) must not stop all the others.
							tx.put(schedules, { ...rest, on: false, stopped: "failures" });
							continue;
						}
						// `rows` reads what was committed, without the writes above.
						const last = (await startsOf(tx, row.id)).find(
							(one) => isLive(one) && !missed.some(({ start }) => start === one.start),
						);
						// The only time of a single one is not skipped: it waits until the open one ends.
						if (after === undefined && last !== undefined && at - due <= DAY_MS) continue;
						tx.put(schedules, {
							...rest,
							...(after === undefined ? { on: false, stopped: "once" as const } : { next: after }),
						});
						const start = startId(row.id, due.toString(36));
						if ((await tx.get(starts, { start })) !== undefined) continue;
						const its = { start, schedule: row.id, due, byHand: false, person: row.person };
						if (at - due > DAY_MS) tx.put(starts, { ...its, state: "missed" });
						else if (last !== undefined)
							tx.put(starts, { ...its, state: "skipped", ...(last.how === undefined ? {} : { how: last.how }) });
						else tx.put(starts, { ...its, state: "waiting" });
						await prune(tx, row.id);
					}
					return null;
				}, ctx),
			live: (_args, ctx) =>
				self.tx(async (tx) => {
					const rows: KeptStart[] = [];
					for (const state of ["waiting", "open"] as const)
						for await (const row of tx.rows(
							starts,
							query(StartRows).where((one) => eq(one.state, state)),
						))
							rows.push(row);
					return rows.toSorted((a, b) => a.due - b.due);
				}, ctx),
			tried: ({ start }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(starts, { start });
					if (row !== undefined && row.triedAt === undefined) tx.update(starts, { start }, { triedAt: now() });
					return row !== undefined;
				}, ctx),
			made: ({ start, thread }, ctx) =>
				self.tx(async (tx) => {
					const kept = (await tx.get(starts, { start }))?.thread;
					if (kept === undefined) tx.update(starts, { start }, { thread });
					return kept ?? thread;
				}, ctx),
			goes: ({ start, how }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(starts, { start });
					if (row === undefined || (row.state === "open" && row.how === how)) return null;
					const at = now();
					// From waiting for the person to working it has its two hours anew; an answer that is missing changes nothing.
					const worksSince = how === "works" && row.how !== "unread" ? at : (row.worksSince ?? at);
					tx.update(starts, { start }, { state: "open", how, worksSince, startedAt: row.startedAt ?? at });
					return null;
				}, ctx),
			ended: ({ start, how, why }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(starts, { start });
					if (row === undefined || !isLive(row)) return null;
					tx.update(
						starts,
						{ start },
						{ state: "ended", how, ...(why === undefined ? {} : { why: why.slice(0, 500) }) },
					);
					const its = await tx.get(schedules, { id: row.schedule });
					if (its === undefined || (how !== "failed" && how !== "done")) return null;
					const failures = how === "failed" ? its.failures + 1 : 0;
					const { next: _next, ...rest } = its;
					if (its.on && failures >= LIMITS.failures)
						tx.put(schedules, { ...rest, on: false, stopped: "failures", failures });
					else tx.update(schedules, { id: its.id }, { failures });
					return null;
				}, ctx),
			isStarted: ({ thread }, ctx) =>
				self.tx(async (tx) => {
					const its = query(StartRows).where((row) => eq(row.thread, thread));
					for await (const _ of tx.rows(starts, its)) return true;
					return false;
				}, ctx),
		};
	});
}
