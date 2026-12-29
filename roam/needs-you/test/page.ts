// A real Pi Roam server with Thermoloop and this plugin, a browser at the page, and runs that ask what `task` asks.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type SessionId,
	sessionOf,
	ThingsList,
	until as untilList,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	type OpenedPage,
	type OpenPageOptions,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { NeedsYouApp } from "../plugin.ts";
import { Runs } from "../vendor/thermoloop/extensions/roam/contract.ts";
import type { RunView } from "../vendor/thermoloop/packages/workflows/verbs.ts";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const WIDE = { width: 1440, height: 900, phone: false };
export const PHONE = { width: 390, height: 844, phone: true };

/** `[file, what to find, what to put there]`: a change of Thermoloop that makes it fail as a real one can. */
export type Patch = readonly [file: string, find: string, put: string];

let copies = 0;
function thermoloop(patches: readonly Patch[]): string {
	const from = process.env.THERMOLOOP_SRC;
	if (from === undefined) throw new Error("Set THERMOLOOP_SRC to a checkout of Thermoloop.");
	const folder = join(realpathSync(mkdtempSync(join(tmpdir(), "needs-you-"))), `thermoloop-${copies++}`);
	for (const path of [
		"package.json",
		"extensions/roam",
		"packages/workflows",
		"packages/kit",
		"node_modules/@earendil-works/pi-schema",
		"node_modules/psychoscript",
		"node_modules/acorn",
	])
		cpSync(join(from, path), join(folder, path), { recursive: true });
	for (const [file, find, put] of patches) {
		const text = readFileSync(join(folder, file), "utf8");
		if (!text.includes(find)) throw new Error(`${file} no longer holds: ${find}`);
		writeFileSync(join(folder, file), text.replace(find, put));
	}
	return folder;
}

/** What a run asks, one question after the other: the step it asks at, and the text. */
export type Question = readonly [phase: string, text: string];

/**
 * Holds back the frames the page sends that name `window.holding`, until `letGo()`: a run that is being read, an answer
 * on its way.
 */
const GATE = `(() => {
	const send = WebSocket.prototype.send;
	const held = [];
	window.holding = sessionStorage.getItem("hold");
	window.held = held;
	window.sent = [];
	const textOf = (data) => typeof data === "string" ? data : new TextDecoder().decode(data);
	WebSocket.prototype.send = function (data) {
		window.sent.push(textOf(data));
		if (window.holding === null || !textOf(data).includes(window.holding)) return send.call(this, data);
		held.push([this, data]);
	};
	window.letGo = () => {
		window.holding = null;
		for (const [socket, data] of held.splice(0)) send.call(socket, data);
	};
})()`;

/** Pi's `mod`, which the browser takes from the machine the test runs on. */
export const MOD = process.platform === "darwin" ? { meta: true } : { ctrl: true };

/** A copy of this plugin with `patches` in it: what only a test server can offer. */
function product(patches: readonly Patch[]): string {
	const folder = join(realpathSync(mkdtempSync(join(tmpdir(), "needs-you-own-"))), "needs-you");
	cpSync(ROOT, folder, {
		recursive: true,
		filter: (path) => !/^(node_modules|test|\.tmp|\.git)(\/|$)/.test(path.slice(ROOT.length)),
	});
	const schema = "node_modules/@earendil-works/pi-schema";
	cpSync(join(ROOT, schema), join(folder, schema), { recursive: true, dereference: true });
	for (const [file, find, put] of patches) {
		const text = readFileSync(join(folder, file), "utf8");
		if (!text.includes(find)) throw new Error(`${file} no longer holds: ${find}`);
		writeFileSync(join(folder, file), text.replace(find, put));
	}
	return folder;
}

export type World = Awaited<ReturnType<typeof world>>;

export async function world(
	more: {
		readonly patches?: readonly Patch[];
		readonly without?: boolean;
		readonly viewport?: OpenPageOptions["viewport"];
		readonly colorScheme?: "light" | "dark";
		readonly as?: OpenPageOptions["as"];
		readonly allowWarnings?: string;
		/** What the test model answers, turn by turn. */
		readonly script?: readonly string[];
		/** Changes of this plugin, for this test's server alone. */
		readonly product?: readonly Patch[];
	} = {},
) {
	const thermo = more.without ? undefined : thermoloop(more.patches ?? []);
	const own = more.product === undefined ? ROOT : product(more.product);
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "needs-you-work-")));
	const cwd = join(folder, "work");
	mkdirSync(cwd);
	mkdirSync(join(folder, "home"));
	process.env.HOME = join(folder, "home");
	const page: OpenedPage = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, ...(thermo === undefined ? [] : [thermo]), own],
			as: more.as ?? owner,
			viewport: more.viewport ?? WIDE,
			...(more.colorScheme === undefined ? {} : { colorScheme: more.colorScheme }),
			...(more.allowWarnings === undefined ? {} : { allowWarnings: more.allowWarnings }),
		},
		context,
	);
	const { server, browser } = page;
	await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: GATE });
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const admin = await owner(server, context);
	const provider =
		thermo === undefined
			? undefined
			: await testModelProvider(
					server,
					{ workspace: pi, by: admin, ...(more.script === undefined ? {} : { script: more.script }) },
					context,
				);
	const link = await server.client(admin, context);
	const runs = <T>(call: (it: Awaited<ReturnType<typeof runsOf>>, ctx: Ctx) => Promise<T>): Promise<T> =>
		link.root(async (ctx) => call(await runsOf(ctx), ctx), context);
	const runsOf = (ctx: Ctx) => ctx.get(Runs, { workspace: pi });

	const model =
		provider === undefined ? undefined : { provider, model: ids.model("faux-1"), thinking: "off" as const };

	/** A run of `task` with a script of the test's own. */
	const start = async (
		key: string,
		title: string,
		lines: readonly string[],
		workflow = "task",
		/** The project that the run is held at; none: Pi. */
		place?: WorkspaceId,
	) => {
		const script = [
			`title(${JSON.stringify(title)});`,
			"const said = [];",
			...lines,
			'return { status: "done", subject: "done", report: [], said };',
		].join("\n");
		await link.root(
			async (ctx) =>
				(await ctx.get(Runs, { workspace: place ?? pi })).start(
					{ request: { key, workflow, cwd, script }, model: model! },
					ctx,
				),
			context,
		);
	};
	/** Lets a run past `gate(name)`. */
	const pass = (name: string) => writeFileSync(join(cwd, name), "");

	/** A run of `task` that asks each question in turn, and returns what was said to each. */
	const ask = async (
		key: string,
		title: string,
		questions: readonly Question[],
		/** `busy`: the run goes on working after its last answer. */
		{ workflow = "task", busy = false, place = undefined as WorkspaceId | undefined } = {},
	) => {
		await start(
			key,
			title,
			[
				...questions.map(
					([phase, text]) => `phase(${JSON.stringify(phase)}); said.push(await input(${JSON.stringify(text)}));`,
				),
				...(busy ? ["await sleep(600_000);"] : []),
			],
			workflow,
			place,
		);
		await runs((it, ctx) => it.show({ key, wait: 30_000 }, ctx));
	};
	const view = async (key: string): Promise<RunView> => (await runs((it, ctx) => it.show({ key }, ctx))).run;
	/** What the script got, once the run has ended. */
	const said = async (key: string): Promise<readonly string[]> => {
		for (;;) {
			const run = await view(key);
			if (run.state === "completed") return (run.result as { said: string[] }).said;
			if (run.state === "failed" || run.state === "stopped")
				throw new Error(`run ${key} ${run.state}: ${run.error}`);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	};
	/** An answer from somewhere else, as a chat or the Inbox gives one. */
	const elsewhere = async (key: string, text: string) => {
		const { question } = await view(key);
		await runs((it, ctx) => it.answer({ key, question: question!.id, text }, ctx));
		// Until it asks again or ends; one that works on is not waited for.
		await runs((it, ctx) => it.show({ key, wait: 3_000 }, ctx));
	};

	const make = (workspace: WorkspaceId, kind: unknown, name: string, input: object) =>
		server.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						kind as typeof Project,
						{ workspace, name, input, by: { kind: "person", person: admin.person } } as never,
						ctx,
					)
				).workspace,
			context,
		);
	const project = (name = "Work", folder = cwd) => make(pi, Project, name, { folder });
	/** A chat in a project, or in Pi ("No project"). */
	const chat = async (place: WorkspaceId, name = "Chat", its: object | undefined = model) =>
		sessionOf(await make(place, SessionWorkspace, name, { model: its }));
	/** Another test model with its own script, for a chat that answers apart from the runs. */
	const scripted = async (name: string, its: readonly unknown[]) => ({
		provider: await testModelProvider(server, { workspace: pi, by: admin, name, script: its as never }, context),
		model: ids.model("faux-1"),
		thinking: "off" as const,
	});
	/** The owner sends `text` to the main agent of `session`, from outside the page. */
	const send = (session: SessionId, text: string) =>
		link.root(async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await untilList(things.list, ({ rows }) => rows.length > 0, ctx)).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const main = await untilList(agent.main, (key) => key !== null, ctx);
			const conversation = await ctx.get(AgentConversation, { session, conversation: main! });
			await withTicks(conversation, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
		}, context);

	const app = `/?app=${NeedsYouApp}`;
	const open = async (key?: string) => {
		await page.open(key === undefined ? app : `/-/${key}?app=${NeedsYouApp}`);
	};
	const seen = (text: string, within = "main") =>
		browser.wait(`document.querySelector(${JSON.stringify(within)})?.textContent.includes(${JSON.stringify(text)})`);
	/** As `browser.wait`, but not for ever: what never shows fails here, and says what. */
	const until = async (expression: string, ms = 15_000) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const found = browser.wait(expression).then(() => "found" as const);
		// The page closes with the test, which ends a wait that lost.
		found.catch(() => {});
		const late = new Promise<"late">((resolve) => {
			timer = setTimeout(() => resolve("late"), ms);
		});
		const got = await Promise.race([found, late]);
		clearTimeout(timer);
		assert.equal(got, "found", `not seen in ${ms} ms: ${expression}`);
	};
	const run = (key: string) => `[data-run="${key}"]`;
	const choice = (id: string) => `[data-choice="${id}"]`;
	const settle = (ms = 500) => new Promise((resolve) => setTimeout(resolve, ms));
	/** Picks a choice as a person does, and confirms it past the double-click guard. */
	const decide = async (id: string, words = "") => {
		await browser.click(choice(id));
		if (words !== "") await browser.type("[data-reason]", words);
		await settle(400);
		await browser.click("[data-confirm]:not([disabled])");
	};
	const press = async (key: string, code = key, more: { repeat?: boolean; ctrl?: boolean; meta?: boolean } = {}) => {
		const text = key === "Enter" ? "\r" : key.length === 1 ? key : "";
		const windowsVirtualKeyCode = key === "Enter" ? 13 : key === "Escape" ? 27 : key.toUpperCase().charCodeAt(0);
		const event = {
			key,
			code,
			windowsVirtualKeyCode,
			modifiers: (more.ctrl ? 2 : 0) + (more.meta ? 4 : 0),
			autoRepeat: more.repeat ?? false,
		};
		await browser.call("Input.dispatchKeyEvent", {
			type: "keyDown",
			...event,
			...(more.ctrl || more.meta ? {} : { text }),
		});
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	};
	const close = () => page.close(context);
	return {
		page,
		server,
		browser,
		pi,
		cwd,
		/** The folder this plugin is loaded from: a copy when it has changes of the test (`product`). */
		own,
		model,
		runs,
		project,
		chat,
		scripted,
		send,
		start,
		pass,
		until,
		ask,
		view,
		said,
		elsewhere,
		open,
		seen,
		run,
		choice,
		settle,
		decide,
		press,
		close,
	};
}

/** A step of `task` that waits for memory until the test passes it, as `waitForMemory` in `flow.js` does: its marks and its looks. */
export const memoryGate = (step: string, name: string): string =>
	[
		`log("${step} waits: the agents' machine has 900 MB of free memory, and ${step} starts with 2100");`,
		`phase("${step}", ["free memory", "ship"]);`,
		`await sh(["sh", "-c", "while [ ! -f ${name} ]; do sleep 0.2; done # MemAvailable"]);`,
		`phase("${step}", ["ship"]);`,
	].join("\n");

/** A line of a script that waits until the test passes it (`World.pass`). */
export const gate = (name: string): string =>
	`await sh(["sh", "-c", "while [ ! -f ${name} ]; do sleep 0.2; done", "gate"]);`;
