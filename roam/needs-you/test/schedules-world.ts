// What the tests of the schedules share: a server whose clock the test moves, and the owner's hold of `Schedules`.
import assert from "node:assert/strict";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type RequestId,
	until as untilValue,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import type { Schedule, Start, TaskModels } from "../schedules.ts";
import { Schedules } from "../schedules.ts";
import type { When } from "../when.ts";
import type { Patch, World } from "./page.ts";
import { world } from "./page.ts";

/** The schedules' clock is moved by `NEEDS_YOU_SHIFT` ms, and looks five times a second. */
export const MOVES: readonly Patch[] = [
	["now.ts", "Date.now()", "Date.now() + Number(process.env.NEEDS_YOU_SHIFT ?? 0)"],
	["clock.ts", "const EVERY_MS = 10_000;", "const EVERY_MS = 200;"],
];
/**
 * A step of a start that throws while `NEEDS_YOU_CRASH` names it, as a stop of the server there would leave things;
 * `NEEDS_YOU_CRASHED` counts how often it did.
 */
export const CRASHES: readonly Patch[] = [
	[
		"clock.ts",
		"(thread, at) => store.made({ start: start.start, thread }, at)",
		`async (thread, at) => {
			const stop = (step) => {
				if (process.env.NEEDS_YOU_CRASH !== step) return;
				process.env.NEEDS_YOU_CRASHED = String(Number(process.env.NEEDS_YOU_CRASHED ?? 0) + 1);
				throw new Error("the server stopped");
			};
			stop("before made");
			const kept = await store.made({ start: start.start, thread }, at);
			stop("after made");
			return kept;
		}`,
	],
	["clock.ts", "const TRIES_MS = 5 * 60_000;", "const TRIES_MS = Infinity;"],
];

const HOUR = 3_600_000;
export const HOURS = (n: number) => n * HOUR;

type Held = Awaited<ReturnType<typeof holdOf>>;
const holdOf = (ctx: Ctx) => ctx.get(Schedules, {});

export type Scheduled = Awaited<ReturnType<typeof scheduled>>;

export async function scheduled(more: Parameters<typeof world>[0] = {}) {
	process.env.NEEDS_YOU_SHIFT = "0";
	delete process.env.NEEDS_YOU_CRASH;
	delete process.env.NEEDS_YOU_CRASHED;
	const it = await world({ ...more, product: [...MOVES, ...(more.product ?? [])] });
	const link = await it.server.client(await owner(it.server, context), context);
	const call = <T>(work: (held: Held, ctx: Ctx) => Promise<T>): Promise<T> =>
		link.root(async (ctx) => work(await holdOf(ctx), ctx), context);

	const move = (ms: number) => {
		process.env.NEEDS_YOU_SHIFT = String(Number(process.env.NEEDS_YOU_SHIFT) + ms);
	};
	const now = () => Date.now() + Number(process.env.NEEDS_YOU_SHIFT);
	/** Moves the clock just past the next time of a schedule, and `more` after it. */
	const reach = async (id: string, ms = 0) => {
		const { next } = await schedule(id);
		assert.ok(next[0] !== undefined, "it has no next time");
		move(next[0] - now() + 1_000 + ms);
	};
	const add = (
		place: string,
		draft: { name?: string; kind?: "chat" | "task"; text?: string; when?: When } = {},
		models?: TaskModels,
	) =>
		call((held, ctx) =>
			held.add(
				{
					key: uuidv7(),
					place: place as WorkspaceId,
					zone: "Asia/Kolkata",
					...{ name: "Check", kind: "chat" as const, text: "say hello", when: { everyHours: 1 } as When },
					...draft,
					...(models === undefined ? {} : { models }),
				},
				ctx,
			),
		);
	const schedule = async (id: string): Promise<Schedule> => {
		const all = await call(async (held, ctx) => untilValue(held.schedules, () => true, ctx));
		const one = all.find((row) => row.id === id);
		assert.ok(one !== undefined, `no schedule ${id}`);
		return one;
	};
	const starts = (id: string): Promise<readonly Start[]> =>
		call(async (held, ctx) => (await untilValue(held.starts, () => true, ctx)).filter((one) => one.schedule === id));
	/** Waits until the starts of a schedule are as `fits` wants them. */
	const startsAre = async (id: string, fits: (all: readonly Start[]) => boolean, ms = 30_000) => {
		const end = Date.now() + ms;
		for (;;) {
			const all = await starts(id);
			if (fits(all)) return all;
			if (Date.now() > end) assert.fail(`the starts of ${id} stay ${JSON.stringify(all)}`);
			await it.settle(100);
		}
	};
	/** `state how` of each start, the newest first. */
	const words = (all: readonly Start[]) =>
		all.map(({ state, how }) => (how === undefined ? state : `${state} ${how}`));
	const confirm = (request: string, models?: TaskModels) =>
		call((held, ctx) =>
			held.confirm(
				{ request: request as RequestId, zone: "Asia/Kolkata", ...(models === undefined ? {} : { models }) },
				ctx,
			),
		);
	return { ...it, link, call, move, now, reach, add, schedule, starts, startsAre, words, confirm };
}

/** The models of a task on the test's provider, as the page sends them. */
export const models = ({ model }: World): TaskModels => ({
	picks: {},
	roles: Object.fromEntries(
		["plan", "build", "review", "verify", "plan-review", "check-answer"].map((step) => [
			step,
			{ model: "faux/faux-1" },
		]),
	),
	model: model! as TaskModels["model"],
});
