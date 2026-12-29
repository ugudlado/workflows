// The clock of the schedules: every 10 seconds it looks at what is open, decides what is due, and starts one thread at
// most. One pass after the other, so nothing here runs beside itself.

import { type Context, isChordError, method, obj, reportError } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { now } from "./now.ts";
import { needsYouPlugin } from "./plugin.ts";
import type { ServerHost } from "./principal.ts";
import { begin, look, Over } from "./starts.ts";
import { type KeptStart, Store } from "./store.ts";

const EVERY_MS = 10_000;
/** How long a thread that works holds back the next start. */
const HOLDS_MS = 2 * 60 * 60_000;
/** How long a start that gets no answer is tried again, a pass each: Thermoloop may still be starting. */
const TRIES_MS = 5 * 60_000;

export const Clock = needsYouPlugin.local("clock", {
	version: 1,
	params: {},
	members: {
		/** Makes the next pass begin now. */
		wake: method(obj({})),
	},
});

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function serveClock(host: ServerHost): void {
	host.serve(Clock, (_params, self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		let asked = false;
		let wake: (() => void) | undefined;

		const follow = async (open: readonly KeptStart[], ctx: Context) => {
			const people = [...new Set(open.map(({ person }) => person))];
			const looks = await Promise.all(
				people.map((person) =>
					look(
						runtime.value,
						person,
						open.filter((one) => one.person === person),
						ctx,
					),
				),
			);
			for (const { start } of open) {
				// One that is left out could not be read.
				const { how = "unread", why } = looks.find((one) => one.has(start))?.get(start) ?? {};
				if (how === "works" || how === "asks" || how === "unread") await store.goes({ start, how }, ctx);
				else await store.ended({ start, how, ...(why === undefined ? {} : { why }) }, ctx);
			}
		};

		const startOne = async (start: KeptStart, ctx: Context) => {
			const schedule = await store.find({ id: start.schedule }, ctx);
			if (schedule === null) return void (await store.ended({ start: start.start, how: "gone" }, ctx));
			if (!(await store.tried({ start: start.start }, ctx))) return;
			try {
				await begin(
					runtime.value,
					schedule,
					start,
					(thread, at) => store.made({ start: start.start, thread }, at),
					ctx,
				);
				await store.goes({ start: start.start, how: "works" }, ctx);
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				const over = error instanceof Over;
				// What was refused is refused again: only what did not answer is worth another try.
				const again = !over && !isChordError(error, "invalid") && now() - (start.triedAt ?? now()) < TRIES_MS;
				if (again) return;
				await store.ended({ start: start.start, how: "failed", why: messageOf(error) }, ctx);
				if (over) await store.stop({ id: schedule.id, why: error.why }, ctx);
			}
		};

		const pass = async (ctx: Context) => {
			await follow(
				(await store.live({}, ctx)).filter(({ state }) => state === "open"),
				ctx,
			);
			await store.decide({}, ctx);
			const live = await store.live({}, ctx);
			const works = live.some(
				({ state, how, worksSince }) =>
					state === "open" && how !== "asks" && now() - (worksSince ?? now()) < HOLDS_MS,
			);
			// "Run now" is the person's own press: it waits for no other thread.
			const next = live.find(({ state, byHand }) => state === "waiting" && (byHand || !works));
			if (next !== undefined) await startOne(next, ctx);
		};

		const run = async (ctx: Context) => {
			const signal = ctx.abortSignal;
			const isOver = () => signal?.aborted === true;
			while (!isOver()) {
				asked = false;
				try {
					await pass(ctx);
				} catch (error) {
					if (!isOver()) reportError("schedules: a pass of the clock", error, ctx);
				}
				if (asked) continue;
				await new Promise<void>((resolve) => {
					const done = () => {
						clearTimeout(timer);
						signal?.removeEventListener("abort", done);
						wake = undefined;
						resolve();
					};
					const timer = setTimeout(done, EVERY_MS);
					wake = done;
					signal?.addEventListener("abort", done);
				});
			}
		};

		// Its own lifetime ends the loop, so an update of the plugin leaves no second clock.
		self.onLive((ctx) => {
			void run(ctx);
		});

		return {
			wake: async () => {
				asked = true;
				wake?.();
				return null;
			},
		};
	});
}
