// The contract of the schedules: what the page holds (`Schedules`, owners only), what the worker of a chat asks
// (`Hints`), and the request that stands as a card in a chat (`Proposal`).

import {
	admin,
	arr,
	bool,
	EpochMs,
	int,
	lit,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type RequestId,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { needsYouPlugin } from "./plugin.ts";
import { Name, When, whenWords } from "./when.ts";

export const LIMITS = {
	/** How many schedules can be on. */
	on: 20,
	/** Failures in a row before a schedule stops itself. */
	failures: 3,
	/** The longest text of a chat's proposal, and of a schedule that the page saves. */
	proposed: 2_000,
	text: 20_000,
	/** How many starts are kept of each schedule. */
	starts: 100,
} as const;

export const Kind = oneOf("task", "chat");
export type Kind = Static<typeof Kind>;

/** What a person or an agent says of a schedule. */
const DraftFields = { name: Name, kind: Kind, text: str({ min: 1, max: LIMITS.text }), when: When };
export const Draft = obj(DraftFields);
export type Draft = Static<typeof Draft>;

/** What a start of `task` asks for beside its text, as New thread works it out. */
export const TaskModels = obj({
	/** The page's own picks, to show them again (`Picks`). */
	picks: map(obj({ provider: opt(str()), type: opt(str()), model: str(), thinking: opt(str()) })),
	/** Thermoloop's `roles`, by step. */
	roles: map(obj({ model: str(), thinking: opt(str()) })),
	model: ModelChoice,
});
export type TaskModels = Static<typeof TaskModels>;

/** Why a schedule is off that the person did not turn off: `once` had its one time. */
export const Stopped = oneOf("failures", "place", "owner", "once");
export type Stopped = Static<typeof Stopped>;

export const Schedule = obj({
	id: str(),
	/** Goes up with each change: a card or a form for an older one is refused. */
	revision: int(),
	name: Name,
	kind: Kind,
	place: WorkspaceId,
	text: str(),
	when: When,
	zone: str(),
	on: bool(),
	stopped: opt(Stopped),
	/** The next three times while it is on. */
	next: arr(EpochMs),
	models: opt(TaskModels),
});
export type Schedule = Static<typeof Schedule>;

/**
 * `waiting`: due, and not started yet. `open`: its thread works or waits for the person. `ended`: it needs nobody.
 * `skipped`: the last one was still open. `missed`: too late.
 */
export const StartState = oneOf("waiting", "open", "ended", "skipped", "missed");
export type StartState = Static<typeof StartState>;

/**
 * Of an open start, and of the open one that a skipped start found: `works`, `asks` (it waits for the person), `unread`
 * (its thread cannot be read now). Of an ended one: `done`, `failed`, `stopped`, `gone` (its thread was deleted).
 */
export const StartHow = oneOf("works", "asks", "unread", "done", "failed", "stopped", "gone");
export type StartHow = Static<typeof StartHow>;

export const Start = obj({
	start: str(),
	schedule: str(),
	/** The time it was due, or the press on "Run now". */
	due: EpochMs,
	byHand: bool(),
	state: StartState,
	how: opt(StartHow),
	/** Why it failed, in the words of what failed. */
	why: opt(str()),
	/** The page's key of its thread: a run's key or `chat/<session>`. */
	thread: opt(str()),
	startedAt: opt(EpochMs),
});
export type Start = Static<typeof Start>;

/** A key that a page makes once for a press, so that two arrivals of it are one. */
const Key = str({ pattern: "^[0-9a-f-]{36}$" });

const Zone = str({ min: 1, max: 100 });

/** Everything that changes a schedule is here, so only an owner of the Pi can: no agent, and no worker. */
export const Schedules = needsYouPlugin.remote("schedules", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { schedules: arr(Schedule), starts: arr(Start) },
	methods: {
		/** The next three times, or what is wrong. */
		next: method(obj({ when: When, zone: Zone }), obj({ times: arr(EpochMs), problem: opt(str()) })),
		/** Makes the schedule `key`, once. It is on. */
		add: method(obj({ key: Key, place: WorkspaceId, zone: Zone, ...DraftFields, models: opt(TaskModels) }), str()),
		/** Changes one that is still at `revision`. */
		change: method(obj({ id: str(), revision: int(), zone: Zone, ...DraftFields, models: opt(TaskModels) })),
		turn: method(obj({ id: str(), on: bool() })),
		/** Starts it once now; its times stay. */
		run: method(obj({ id: str(), key: Key })),
		remove: method(obj({ id: str() })),
		/** Does what the open card `request` says, as the person who presses, and closes the card. */
		confirm: method(obj({ request: str<RequestId>(), zone: Zone, models: opt(TaskModels) })),
		/** The zone that the page runs in, for the hints of chats. */
		zone: method(obj({ zone: Zone })),
	},
});

export const Deed = oneOf("create", "change", "pause", "resume", "run", "delete");
export type Deed = Static<typeof Deed>;

/** What a card shows, as the server worked it out: `now` is the schedule as it is, `to` as it would be. */
export const Proposed = obj({
	do: Deed,
	place: WorkspaceId,
	/** The schedule that it is about, and as which revision. */
	id: opt(str()),
	revision: opt(int()),
	now: opt(Draft),
	to: opt(Draft),
	zone: str(),
});
export type Proposed = Static<typeof Proposed>;

export const Proposal = needsYouPlugin.request("proposal", {
	version: 1,
	input: Proposed,
	answer: lit("done"),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	// The agent hears nothing of it: it said all that it has to say.
	notice: false,
	lasts: 24 * 60 * 60_000,
	title: "Schedule",
	describe: ({ do: deed, now, to }) => {
		const one = to ?? now;
		const word = { create: "New", change: "Change", pause: "Pause", resume: "Resume", run: "Run", delete: "Delete" }[
			deed
		];
		return one === undefined ? word : `${word}: ${one.name}, ${whenWords(one.when)}`;
	},
});

/** For the worker of one session, and for nobody else. It reads; it changes nothing. */
export const Hints = needsYouPlugin.remote("hints", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** The hint for this session's messages; none: it is no chat of a person. */
		hint: method(obj({}), union([str(), nul()])),
		/** What the marker in an answer asks for, checked and filled in; none: nothing that a card can show. */
		proposed: method(obj({ answer: str() }), union([Proposed, nul()])),
	},
});
