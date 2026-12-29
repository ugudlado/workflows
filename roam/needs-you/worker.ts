// The worker facet: in a chat it tells the agent of the schedules (`Hints`), and puts what the answer asks for before
// the person as a card. It runs in every chat of the Pi, so whatever goes wrong here, the message and the answer stay as
// they are.

import { type Context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import {
	chord,
	defineExtension,
	defineTask,
	GenerationTask,
	hook,
	hookTask,
	raiseAsAgents,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { mayAsk } from "./hint.ts";
import { needsYouPlugin } from "./plugin.ts";
import { Hints, Proposal } from "./schedules.ts";

type Hooks = Parameters<typeof hook<typeof GenerationTask>>[1];
type HookApi = Parameters<NonNullable<Hooks["afterRun"]>>[1];
type EntryId = Parameters<NonNullable<Hooks["afterRun"]>>[0]["answer"];
type Message = Parameters<NonNullable<Hooks["beforeRequest"]>>[0]["messages"][number];
type Id = HookApi["conversationId"];

/** How long a message waits for its hint, and a card for the server. */
const HINT_MS = 2_000;
const CARD_MS = 15_000;

/** `work`; none when it fails or takes longer than `ms`. */
async function quietly<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => resolve(undefined), ms);
	});
	try {
		return await Promise.race([work, late]);
	} catch {
		return undefined;
	} finally {
		clearTimeout(timer);
	}
}

export default defineFacet((host) => {
	contribute(host, needsYouPlugin.id("proposals"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		const harness = part.registry(SessionHarness);

		/** Raises the card of an answer. The run ends as it would without it, whatever comes of this. */
		const Propose = defineTask<{ answer: string }, { phase: "raise" }, null>({
			name: needsYouPlugin.id("propose"),
			version: 1,
			initial: () => ({ phase: "raise" }),
			phases: {
				raise: async ({ input: { answer } }, task, context) => {
					const { taskId, conversationId } = task;
					const { session } = runtime.value;
					const raised = chord(
						async (ctx) => (await ctx.get(Hints, { session })).proposed({ answer }, ctx),
						context,
					).then(
						(input) =>
							input &&
							// The same task raises the same request, also after a restart.
							raiseAsAgents(
								Proposal,
								{ input, why: "" },
								withRequestInvocation({ taskId, conversationId, callId: `schedule-${taskId}` }, context),
							),
					);
					await quietly(CARD_MS, raised);
					context.abortSignal?.throwIfAborted();
					await task.commit(
						() => ({ status: "terminal", outcome: { status: "completed", result: null } }),
						context,
					);
				},
			},
			abort: (_task, task, context) =>
				task.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
		});

		/** The server's answer "none" is for good: a run and its subagents ask once. Anything else is asked again. */
		let none = false;
		/** The hint of the newest message: asked for once, and the same one for each step of its answer. */
		let last: { readonly at: string; readonly hint: Promise<string | undefined> } | undefined;

		/** Whether it is a conversation of the chat itself, and no subagent's. */
		const isMain = async (id: Id, context: Context) => {
			const record = await harness.value?.durable.commit((tx) => tx.conversation(id), context);
			return record !== undefined && record.owner === undefined;
		};

		const askHint = async (context: Context): Promise<string | undefined> => {
			const { session } = runtime.value;
			const got = await chord(async (ctx) => (await ctx.get(Hints, { session })).hint({}, ctx), context);
			if (got === null) none = true;
			return got ?? undefined;
		};
		const hintFor = (at: string, context: Context): Promise<string | undefined> => {
			// Its wait is kept with it, so a server that does not answer holds up the first step alone.
			if (last?.at !== at) last = { at, hint: quietly(HINT_MS, askHint(context)) };
			return last.hint;
		};

		const hinted = async (messages: readonly Message[], conversation: Id, context: Context) => {
			const at = messages.findLastIndex(({ role }) => role === "user");
			const message = messages[at];
			if (none || message?.role !== "user" || !(await isMain(conversation, context))) return undefined;
			const hint = await hintFor(`${conversation}:${at}:${message.timestamp}`, context);
			if (hint === undefined) return undefined;
			const { content } = message;
			const more =
				typeof content === "string"
					? `${content}\n\n${hint}`
					: [...content, { type: "text" as const, text: `\n\n${hint}` }];
			return { messages: messages.with(at, { ...message, content: more }) };
		};

		const asked = async (answer: EntryId, api: HookApi, context: Context) => {
			if (none || !(await isMain(api.conversationId, context))) return undefined;
			const text = answerIn(await api.entry(answer, context));
			return mayAsk(text) ? { tasks: [hookTask(Propose, { answer: text })] } : undefined;
		};

		part.contribute(HarnessPlugins, [
			defineExtension({
				name: needsYouPlugin.id("proposals"),
				tasks: [Propose],
				hooks: [
					hook(GenerationTask, {
						beforeRequest: ({ messages }, api, context) =>
							quietly(HINT_MS, hinted(messages, api.conversationId, context)),
						afterRun: ({ answer }, api, context) => quietly(HINT_MS, asked(answer, api, context)),
					}),
				],
			}),
		]);
	});
});

/** The words of an entry's answer. */
function answerIn(entry: unknown): string {
	const model = (entry as { readonly model?: readonly { readonly content?: unknown }[] } | undefined)?.model?.[0];
	const parts = Array.isArray(model?.content)
		? (model.content as { readonly type?: string; readonly text?: string }[])
		: [];
	return parts.map(({ type, text }) => (type === "text" ? (text ?? "") : "")).join("");
}
