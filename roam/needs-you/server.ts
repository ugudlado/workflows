// The server facet: the schedules for the page, what the worker of a chat may ask, and the clock.

import {
	allow,
	constant,
	contribute,
	defineFacet,
	deny,
	invalid,
	Request,
	type SessionId,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { admitOwner, ServerRuntime, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Clock, serveClock } from "./clock.ts";
import { hintOf, markerIn } from "./hint.ts";
import { now } from "./now.ts";
import { needsYouPlugin } from "./plugin.ts";
import type { RootCtx } from "./principal.ts";
import { Hints, Proposal, type Proposed, type Schedule, Schedules, type Start } from "./schedules.ts";
import { CHAT } from "./starts.ts";
import { type Kept, type KeptStart, Store, serveStore } from "./store.ts";
import { clockWords, nextTimes, whenProblem } from "./times.ts";
import { inOrder } from "./when.ts";

/** The rows of a live query, all of them. */
const ALL = { first: 100_000 };
const TIMES = 3;

const draftOf = ({ name, kind, text, when }: Kept) => ({ name, kind, text, when });

function shown(row: Kept): Schedule {
	const { id, revision, name, kind, place, text, when, zone, on, stopped, next, models } = row;
	return {
		...{ id, revision, name, kind, place, text, when, zone, on },
		next: next === undefined ? [] : ([next, ...nextTimes(when, zone, next, TIMES - 1)] as Schedule["next"]),
		...(stopped === undefined ? {} : { stopped }),
		...(models === undefined ? {} : { models }),
	};
}

function shownStart({ start, schedule, due, byHand, state, how, why, thread, startedAt }: KeptStart): Start {
	return {
		...{ start, schedule, due: due as Start["due"], byHand, state },
		...(how === undefined ? {} : { how }),
		...(why === undefined ? {} : { why }),
		...(thread === undefined ? {} : { thread }),
		...(startedAt === undefined ? {} : { startedAt: startedAt as Start["due"] }),
	};
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [Proposal]);
	serveStore(host);
	serveClock(host);
	// Held from the start of the server, with no page open.
	contribute(host, needsYouPlugin.id("clock-runs"), (part) => {
		part.get(Clock, {});
	});

	host.serve(
		Schedules,
		(_params, principal, _admitted, serving) => {
			const store = serving.get(Store, {});
			const clock = serving.get(Clock, {});
			const runtime = serving.registry(ServerRuntime);
			// Only an owner is admitted, and an owner is a person.
			const { person } = principal as Extract<typeof principal, { readonly kind: "person" }>;

			return {
				schedules: serving.derive([serving.liveQuery(store.schedules.all, {}, ALL)], ([{ rows }]) =>
					rows.map(shown),
				),
				starts: serving.derive([serving.liveQuery(store.starts.all, {}, ALL)], ([{ rows }]) =>
					rows.map(shownStart),
				),
				next: async ({ when, zone }) => {
					const problem = whenProblem(when, zone);
					if (problem !== undefined) return { times: [], problem };
					const times = nextTimes(when, zone, now(), TIMES) as Schedule["next"];
					return times.length > 0 ? { times } : { times, problem: "This time is past. Pick a later one." };
				},
				add: ({ key, place, zone, models, ...draft }, ctx) =>
					store.add({ key, place, zone, person, draft, ...(models === undefined ? {} : { models }) }, ctx),
				change: ({ id, revision, zone, models, ...draft }, ctx) =>
					store.change(
						{ id, revision, zone, person, key: uuidv7(), draft, ...(models === undefined ? {} : { models }) },
						ctx,
					),
				turn: (args, ctx) => store.turn(args, ctx),
				run: async (args, ctx) => {
					await store.run({ ...args, person }, ctx);
					return clock.wake({}, ctx);
				},
				remove: (args, ctx) => store.remove(args, ctx),
				zone: async ({ zone }, ctx) => {
					if (whenProblem({ everyHours: 1 }, zone) === undefined) await store.setZone({ zone }, ctx);
					return null;
				},
				confirm: async ({ request, zone, models }, ctx) => {
					const card = await ctx.get(Request, { request });
					const view = await withTicks(card, "view")!.read({}, ctx);
					const session = view.conversation?.session;
					if (view.type !== Proposal.name || view.outcome !== null || session === undefined)
						throw invalid("args", "This card is closed. Ask in the chat again.");
					const asked = Proposal.inputAt(view.input) as Proposed;
					const place = await runtime.value.host.root((root) => placeOfChat(session, root), ctx);
					const scheduled = await store.isStarted({ thread: CHAT + session }, ctx);
					if (place === undefined || scheduled || place !== asked.place)
						throw invalid("args", "This chat is in another place now.");
					await done(asked, { request, zone, ...(models === undefined ? {} : { models }) }, ctx);
					await withTicks(card, "respond")!.answer({ answer: "done" }, ctx);
					return null;
				},
			};

			/** Does what a card says; done twice for one card it is done once. */
			async function done(
				asked: Proposed,
				by: Pick<Parameters<typeof store.add>[0], "zone" | "models"> & { readonly request: string },
				ctx: RootCtx,
			): Promise<void> {
				const { do: deed, id, revision, place, to } = asked;
				const { request: key, zone, models } = by;
				const more = models === undefined ? {} : { models };
				if (deed === "create") {
					await store.add({ key, place, zone, person, draft: to!, ...more }, ctx);
					return;
				}
				const row = await store.find({ id: id! }, ctx);
				if (row === null) {
					if (deed === "delete") return;
					throw invalid("args", "This schedule is gone.");
				}
				if (row.place !== place) throw invalid("args", "This schedule is of another project.");
				// What the card shows is what it does: also a card that something else raised.
				const same = row.revision === revision && JSON.stringify(asked.now) === JSON.stringify(draftOf(row));
				if (!same && row.key !== key)
					throw invalid("args", "This schedule was changed in the meantime. Ask in the chat again.");
				if (deed === "change")
					await store.change({ id: row.id, revision: row.revision, key, zone, person, draft: to!, ...more }, ctx);
				else if (deed === "delete") await store.remove({ id: row.id }, ctx);
				else if (deed === "run") {
					await store.run({ id: row.id, key, person }, ctx);
					await clock.wake({}, ctx);
				} else await store.turn({ id: row.id, on: deed === "resume" }, ctx);
			}
		},
		{ admit: admitOwner },
	);

	host.serve(
		Hints,
		({ session }, _principal, _admitted, serving) => {
			const store = serving.get(Store, {});
			const runtime = serving.registry(ServerRuntime);
			/** The place of the chat; none: a run's session, a subagent's, or one that a schedule started. */
			const placeOf = async (ctx: RootCtx) => {
				const place = await runtime.value.host.root((root) => placeOfChat(session, root), ctx);
				return place === undefined || (await store.isStarted({ thread: CHAT + session }, ctx)) ? undefined : place;
			};
			const zoneOf = async (ctx: RootCtx) =>
				(await store.zone({}, ctx)) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
			const known = async (place: WorkspaceId, ctx: RootCtx) =>
				(await store.all({}, ctx)).filter((one) => one.place === place);

			return {
				hint: async (_args, ctx) => {
					const place = await placeOf(ctx);
					if (place === undefined) return null;
					const zone = await zoneOf(ctx);
					return hintOf(clockWords(now(), zone), zone, await known(place, ctx));
				},
				proposed: async ({ answer }, ctx) => {
					const marker = markerIn(answer);
					const place = marker === undefined ? undefined : await placeOf(ctx);
					if (marker === undefined || place === undefined) return null;
					const zone = await zoneOf(ctx);
					const base = { do: marker.do, place, zone };
					if (marker.do === "create") {
						const { do: _do, when, ...rest } = marker;
						if (whenProblem(when, zone) !== undefined) return null;
						return { ...base, to: { ...rest, when: inOrder(when) } };
					}
					const row = (await known(place, ctx)).find(({ id }) => id === marker.id);
					if (row === undefined) return null;
					const about = { ...base, id: row.id, revision: row.revision, zone: row.zone, now: draftOf(row) };
					if (marker.do !== "change") return about;
					const { do: _do, id: _id, ...changes } = marker;
					const to = { ...draftOf(row), ...changes };
					const next = { ...to, when: inOrder(to.when) };
					if (whenProblem(next.when, row.zone) !== undefined) return null;
					return JSON.stringify(next) === JSON.stringify(draftOf(row)) ? null : { ...about, to: next };
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("schedules: only a session asks for its own hint"),
				),
		},
	);
});

/** The project of a chat, or Pi; none for a session that is no chat of a person: a run's is in a room of its own. */
async function placeOfChat(session: SessionId, root: RootCtx): Promise<WorkspaceId | undefined> {
	const info = await until((await root.get(Workspace, { workspace: session })).info, () => true, root);
	if (info.kind !== SessionWorkspace.name || info.parent === null) return undefined;
	if (info.parent === (await (await root.get(Things, {})).pi({}, root))) return info.parent;
	const above = await until((await root.get(Workspace, { workspace: info.parent })).info, () => true, root);
	return above.kind === Project.name ? info.parent : undefined;
}
