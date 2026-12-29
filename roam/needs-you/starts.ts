// Starts the thread of a schedule and says how it goes, as the person of the schedule: with the same rights as a press
// of theirs, and none once they are no owner.

import {
	type Context,
	invalid,
	isChordError,
	type PersonId,
	RequestInbox,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	callerKey,
	makeWorkspace,
	OwnerAccess,
	People,
	type ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { now } from "./now.ts";
import type { RootCtx } from "./principal.ts";
import type { StartHow } from "./schedules.ts";
import type { Kept, KeptStart } from "./store.ts";
import { Runs } from "./vendor/thermoloop/extensions/roam/contract.ts";
import { outcomeOf } from "./vendor/thermoloop/packages/workflows/outcome.ts";
import type { RunView } from "./vendor/thermoloop/packages/workflows/verbs.ts";
import { dayWords } from "./when.ts";

/** How long a start may take, and a look at a thread. */
const START_MS = 60_000;
const LOOK_MS = 8_000;
/** How long a thread that was just started may be missing from what is read. */
const ARRIVE_MS = 5 * 60_000;
/** How many of the newest runs one look reads; an older one is asked for by its key. */
const RUNS = 100;

/** Why nothing can start any more, whatever is tried: the schedule stops itself. */
export class Over extends Error {
	readonly why: "place" | "owner";
	constructor(why: "place" | "owner") {
		super(why === "place" ? "Its project is gone." : "The person who made it is no owner of this Pi any more.");
		this.why = why;
	}
}

/** `work`, given up after `ms`: one thread that does not answer must not stop the clock. */
async function within<T>(
	ms: number,
	late: string,
	context: Context,
	work: (context: Context) => Promise<T>,
): Promise<T> {
	const inner = withCancel(context);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const over = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			reject(new Error(late));
			inner.cancel();
		}, ms);
	});
	const got = work(inner.context);
	got.catch(() => {});
	try {
		return await Promise.race([got, over]);
	} finally {
		clearTimeout(timer);
		inner.cancel();
	}
}

/** Calls Pi Roam as `person`. */
export async function asPerson<T>(
	{ host }: ServerRuntime,
	person: PersonId,
	work: (ctx: RootCtx) => Promise<T>,
	context: Context,
): Promise<T> {
	const name = await host.root(async (ctx) => {
		const known = await (await ctx.get(People, {})).named({ person }, ctx);
		const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
		return known === null || !(await until(access.owner, () => true, ctx)) ? undefined : known.name;
	}, context);
	if (name === undefined) throw new Over("owner");
	return host.root(work, context, { principal: { kind: "person", person, name } });
}

/** The model of a chat in a place that sets none: the first on offer, as the page's own start box takes. */
async function modelFor(place: WorkspaceId, ctx: RootCtx): Promise<{ readonly model?: ModelChoice }> {
	if ((await nearestDefaults(place, ctx)).model !== null) return {};
	const models = await ctx.get(SessionModels, { workspace: place, agents: "new" });
	await until(models.complete, (complete) => complete, ctx);
	const rows = (await withTicks(models, "worker")?.list({}, ctx)) ?? [];
	// The nearest provider is the last one.
	const row = rows.findLast((one) => one.models.length > 0);
	if (row === undefined) throw invalid("args", "No model is on offer in this project.");
	return { model: { provider: row.provider, model: row.models[0]!.model, thinking: "medium" } };
}

/** As the page's own key of a chat (`chatKey`). */
export const CHAT = "chat/";

/**
 * Starts the thread of `start`. Done twice it gives one thread: a run by its key; a chat by `made`, which keeps it before
 * the prompt is sent, and by the request id of the prompt.
 */
export async function begin(
	runtime: ServerRuntime,
	schedule: Kept,
	start: KeptStart,
	made: (thread: string, context: Context) => Promise<string>,
	context: Context,
): Promise<void> {
	const { place, name, text, kind, zone } = schedule;
	const { person } = start;
	const late =
		kind === "task" ? "Thermoloop does not answer, or is not installed." : "Pi Roam did not answer in time.";
	await within(START_MS, late, context, (inner) =>
		asPerson(
			runtime,
			person,
			async (ctx) => {
				const things = await ctx.get(Things, {});
				if ((await things.factsOf({ rows: [place] }, ctx)).length === 0) throw new Over("place");
				if (kind === "task") {
					const { location } = await nearestDefaults(place, ctx);
					if (location?.kind !== "folder")
						throw invalid("args", "Sessions of this project start in no folder, so it cannot take a task.");
					const { models } = schedule;
					if (models === undefined) throw invalid("args", "It has no models. Change it and save it again.");
					// Not from the name, which may change between two tries.
					const key = start.start;
					const none = place === (await things.pi({}, ctx));
					const runs = await ctx.get(Runs, { workspace: place });
					const args = { task: text, ...(none ? { local: true } : {}) };
					const request = { key, workflow: "task", cwd: location.location.folder, args, roles: models.roles };
					await runs.start({ request, model: models.model } as Parameters<typeof runs.start>[0], ctx);
					await made(key, ctx);
					return;
				}
				let session = start.thread?.startsWith(CHAT) ? (start.thread.slice(CHAT.length) as SessionId) : undefined;
				if (session === undefined) {
					const { workspace } = await makeWorkspace(
						things,
						SessionWorkspace,
						{
							workspace: place,
							name: `${name}, ${dayWords(start.due, zone)}`,
							// As the server: only it may read the merged list of models.
							input: await runtime.host.root((root) => modelFor(place, root), inner),
							by: { kind: "person", person },
						},
						ctx,
					);
					// Another try may have been first, given up here and done there: then its chat is the one.
					session = (await made(CHAT + sessionOf(workspace), ctx)).slice(CHAT.length) as SessionId;
				}
				const at = session;
				// As the server: the control of a session is its alone. The words stand there as the person's.
				await runtime.host.root(async (root) => {
					const control = await root.get(SessionControl, { session: at });
					const author = { kind: "person" as const, person, name: (ctx.principal as { name: string }).name };
					await control.send({ text, requestId: `schedule:${start.start}`, author }, root);
				}, inner);
			},
			inner,
		),
	);
}

export type Going = { readonly how: StartHow; readonly why?: string };

function ofRun(run: Pick<RunView, "state" | "result" | "exit" | "error">): Going {
	if (run.state === "waiting") return { how: "asks" };
	const { kind, status, error, missed } = outcomeOf(run);
	if (kind === "open") return { how: "works" };
	if (kind === "stopped" || status === "stopped") return { how: "stopped" };
	const why = error ?? missed?.why;
	// As the list of threads says it: one that was blocked failed; another short end is an end.
	if (kind === "failed" || status === "blocked") return { how: "failed", ...(why === undefined ? {} : { why }) };
	return { how: "done" };
}

/** How the open starts of one person go; one that is left out could not be read, and is never ended for it. */
export async function look(
	runtime: ServerRuntime,
	person: PersonId,
	starts: readonly KeptStart[],
	context: Context,
): Promise<ReadonlyMap<string, Going>> {
	const found = new Map<string, Going>();
	const young = (start: KeptStart) => now() - (start.startedAt ?? now()) < ARRIVE_MS;
	const tasks = starts.filter(({ thread }) => thread !== undefined && !thread.startsWith(CHAT));
	const chats = starts.filter(({ thread }) => thread?.startsWith(CHAT));
	const tasksGo = async (ctx: RootCtx) => {
		const runs = await ctx.get(Runs, {
			workspace: (await (await ctx.get(Things, {})).pi({}, ctx)) as WorkspaceId,
		});
		// The list is what the runs reported: it wakes no session, as `show` does.
		const all = (await runs.list({ limit: RUNS }, ctx)) as readonly RunView[];
		for (const start of tasks) {
			const run = all.find(({ key }) => key === start.thread);
			if (run !== undefined) found.set(start.start, ofRun(run));
			else if (young(start)) found.set(start.start, { how: "works" });
			else
				try {
					found.set(start.start, ofRun((await runs.show({ key: start.thread! }, ctx)).run));
				} catch (error) {
					const gone = isChordError(error, "invalid") && error.message === `no run ${start.thread}`;
					found.set(start.start, { how: gone ? "gone" : "unread" });
				}
		}
	};
	const chatsGo = async (ctx: RootCtx) => {
		const sessions = chats.map(({ thread }) => thread!.slice(CHAT.length) as WorkspaceId);
		const facts = await (await ctx.get(Things, {})).factsOf({ rows: sessions }, ctx);
		const asking = await askingOf(runtime, person, ctx);
		for (const [at, start] of chats.entries()) {
			const summary = facts.find(({ row }) => row === sessions[at])?.summary as
				| { readonly run: string; readonly reason?: string; readonly answeredAt: number }
				| null
				| undefined;
			found.set(start.start, ofChat(summary, asking?.has(sessions[at]!) ?? false, young(start)));
		}
	};
	const read = (work: (inner: Context) => Promise<void>) =>
		within(LOOK_MS, "no answer", context, work).catch(() => {});
	await Promise.all([
		// Thermoloop shows its runs to an owner only: those of a person who is none any more are followed no
		// longer, so that the next time stops the schedule for it.
		tasks.length > 0 &&
			read((inner) =>
				asPerson(runtime, person, tasksGo, inner).catch((error) => {
					if (!(error instanceof Over)) throw error;
					for (const { start } of tasks) found.set(start, { how: "stopped", why: error.message });
				}),
			),
		chats.length > 0 && read((inner) => runtime.host.root(chatsGo, inner)),
	]);
	return found;
}

/** `summary`: none for a chat that is gone, null for one that said nothing yet. */
function ofChat(
	summary: { readonly run: string; readonly reason?: string; readonly answeredAt: number } | null | undefined,
	asks: boolean,
	young: boolean,
): Going {
	if (summary === undefined) return { how: young ? "works" : "gone" };
	if (asks) return { how: "asks" };
	if (summary?.run === "busy") return { how: "works" };
	if (summary?.run === "failed")
		return { how: "failed", ...(summary.reason === undefined ? {} : { why: `Its model failed: ${summary.reason}` }) };
	if (summary?.run === "stopped") return { how: "stopped" };
	if ((summary?.answeredAt ?? 0) > 0) return { how: "done" };
	return young ? { how: "works" } : { how: "failed", why: "It never began to answer." };
}

/** The chats where something waits for the person: their own Inbox says it, as on the page. */
async function askingOf(runtime: ServerRuntime, person: PersonId, context: Context): Promise<ReadonlySet<string>> {
	try {
		return await asPerson(
			runtime,
			person,
			async (ctx) => {
				const inbox = await ctx.get(RequestInbox, {});
				const sessions = new Set<string>();
				for (let after: Parameters<typeof inbox.actionablePage>[0]["after"]; ; ) {
					const page = await inbox.actionablePage({ limit: 100, ...(after === undefined ? {} : { after }) }, ctx);
					for (const { conversation } of page.rows)
						if (conversation !== undefined) sessions.add(conversation.session);
					if (page.next === undefined) return sessions;
					after = page.next;
				}
			},
			context,
		);
	} catch (error) {
		// Nobody is asked who is no owner any more.
		if (error instanceof Over) return new Set();
		throw error;
	}
}
