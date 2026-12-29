// What the tests of New thread's task share: a `task` of their own in the project's folder, the test model taken for a
// harness, and what a step's conversation ran on.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { Runs, RunsKind } from "../vendor/thermoloop/extensions/roam/contract.ts";
import type { Patch, World } from "./page.ts";

/** The page knows a provider's type by its name: the test's is "Faux". */
export const KNOWS_FAUX: Patch = [
	"models.ts",
	'Antigravity: "antigravity",',
	'Antigravity: "antigravity",\n\tFaux: "faux",',
];
/** The standard on the test model, so that a start with no pick can run. */
export const STANDARD_ON_FAUX: Patch = [
	"models.ts",
	`export const STANDARD: Record<Group, Pick> = {
	plan: { type: "claude-code", model: "opus" },
	build: { type: "claude-code", model: "sonnet" },
	review: { type: "claude-code", model: "fable" },
};`,
	`export const STANDARD: Record<Group, Pick> = {
	plan: { type: "faux", model: "faux-1" },
	build: { type: "faux", model: "faux-1" },
	review: { type: "faux", model: "faux-1" },
};`,
];
/** Thermoloop refuses the start while `NEEDS_YOU_REFUSE` is set. */
export const REFUSES: Patch = [
	"extensions/roam/server.ts",
	"start: async ({ request, model, shell }, ctx) => {",
	'start: async ({ request, model, shell }, ctx) => {\n\t\t\t\t\tif (process.env.NEEDS_YOU_REFUSE) throw invalid("args", "refused by the test");',
];

const STEPS = '["plan", "check-answer", "plan-review", "build", "review", "verify"]';
/** As the workflow does: each step's model by its own role, one logged line, a text with "fail" fails at Plan. */
const task = (worktree: boolean) => `export const meta = {
	description: "The test's task",
	args: {
		task: { type: "text", description: "What to do", positional: true, required: true, label: "task" },
		local: { type: "boolean", description: "Keep the change on this machine" },
	},
	${worktree ? "worktree: true," : ""}
	exit: { done: 0 },
};
title(args.task.split("\\n")[0]);
log(\`Models: \${${STEPS}.map((id) => \`\${id} \${config.roles?.[id]?.model ?? "claude-code/none"}\`).join(", ")}\`);
phase("plan", []);
if (args.task.includes("fail")) throw new Error("this machine has no such model");
await session({ as: "plan" }).ask("plan it");
await session({ as: "build" }).ask("build it");
return { status: "done", subject: "done", report: ["It is done.", "local: " + (args.local === true), "cwd: " + cwd] };
`;

export function taskIn({ cwd }: World, { config, worktree = false }: { config?: object; worktree?: boolean } = {}) {
	mkdirSync(join(cwd, ".workflows", "scripts"), { recursive: true });
	writeFileSync(join(cwd, ".workflows", "scripts", "task.js"), task(worktree));
	if (config !== undefined) writeFileSync(join(cwd, ".workflows", "config.json"), JSON.stringify(config));
}

export const AREA = '[aria-label="What the task is"]';
export const SUBMIT = 'form[aria-label="New task"] button[type="submit"]';

/** The runs, as the owner's list holds them. */
export async function rowsOf({ runs }: World) {
	return runs(async (it, ctx) => (await it.list({}, ctx)) as unknown as { key: string }[]);
}

/** The session of a run, as the list of runs of the Pi has it. */
async function sessionIn(pi: WorkspaceId, key: string, ctx: Ctx) {
	const things = await ctx.get(ThingsList, { workspace: pi, kind: RunsKind.name, from: "" });
	const [row] = (await until(things.list, ({ rows }) => rows.length > 0, ctx)).rows;
	const list = withTicks(await ctx.get(RunsKind.contract, { workspace: pi, thing: idOf(RunsKind, row!)! }), "read")!;
	const runs = await until(list.runs, (all) => all.some((one) => one.key === key), ctx);
	return runs.find((one) => one.key === key)!.session;
}

/** Each step's label with the model and level that its conversation ran on. */
export async function usedBy({ server, pi }: World, key: string) {
	const link = await server.client(await owner(server, context), context);
	return link.root(async (ctx) => {
		const session = await sessionIn(pi as WorkspaceId, key, ctx);
		const detail = (await (await ctx.get(Runs, { workspace: pi as WorkspaceId })).show({ key }, ctx)) as unknown as {
			steps: { label: string; conversation?: string }[];
		};
		const out: (string | undefined)[][] = [];
		for (const step of detail.steps.filter((one) => one.conversation !== undefined)) {
			const at = { session, conversation: step.conversation! };
			const read = withTicks(await ctx.get(AgentConversation, at as never), "read")!;
			const text = JSON.stringify(await read.entries({ limit: 20, order: "descending" }, ctx));
			const found = (field: string) => new RegExp(`"${field}":"([^"]+)"`).exec(text)?.[1];
			out.push([step.label, found("model"), found("thinkingLevel")]);
		}
		assert.ok(out.length > 0, "no conversation");
		return out;
	}, context);
}

/** Gives Pi a start folder, on the machine of `like`'s, as its owner does in Pi's settings. */
export async function piFolder({ server, pi, cwd }: World, like: WorkspaceId) {
	const link = await server.client(await owner(server, context), context);
	await link.root(async (ctx) => {
		// The nearest of the list is the last one.
		const nearest = async (workspace: WorkspaceId) => {
			const things = await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" });
			const rows = (await until(things.list, (value) => value.rows.length > 0, ctx)).rows;
			const row = rows.findLast((one) => !one.hidden)!;
			return ctx.get(SessionDefaultsKind.contract, { workspace, thing: idOf(SessionDefaultsKind, row)! });
		};
		const theirs = withTicks(await nearest(like), "read")!;
		const now = await until(theirs.defaults, (value) => value.location !== null, ctx);
		const { location } = now as unknown as { location: { location: { machine: string } } };
		await withTicks(await nearest(pi as WorkspaceId), "edit")!.setFields(
			{ location: { kind: "folder", location: { machine: location.location.machine as never, folder: cwd } } },
			ctx,
		);
	}, context);
}

export const textIn = (selector: string) => `(document.querySelector(${JSON.stringify(selector)})?.innerText ?? "")`;

export function form(it_: World) {
	const { browser, until, settle, press } = it_;
	const area = () => browser.evaluate<string>(`document.querySelector('${AREA}').value`);
	/** Opens New thread of a place, a fresh page. */
	const openNew = async (place: string) => {
		await it_.page.open(`/-/project/${place}?app=ugudlado.needsyou.home`);
		await until(`!!document.querySelector('${AREA}')`);
	};
	const write = async (text: string) => {
		await until(`!!document.querySelector('${AREA}')`);
		await browser.type(AREA, text);
	};
	const startable = () => until(`document.querySelector('${SUBMIT}')?.disabled === false`);
	/** Presses the button of that name, or with that in it. */
	const click = (words: string, within = "main") =>
		browser.evaluate(
			`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((one) => one.textContent.startsWith(${JSON.stringify(words)})).click()`,
		);
	/** Picks `model` for one of Plan, Build, Review; the pickers are opened first. */
	const pick = async (group: string, model: string) => {
		const trigger = `[data-pick="${group}"] button[aria-label="Model"]`;
		await until(`!!document.querySelector('${trigger}') || !!document.querySelector('form')`);
		if (await browser.evaluate(`!document.querySelector('${trigger}')`)) await click("Change");
		await until(`!!document.querySelector('${trigger}')`);
		await browser.click(trigger);
		const option = `[...document.querySelectorAll("[role=option]")].find((one) => one.innerText.startsWith(${JSON.stringify(model)}))`;
		await until(`!!${option}`);
		await settle(300);
		await browser.evaluate(`${option}.click()`);
		await until(`${textIn(`[data-pick="${group}"]`)}.includes(${JSON.stringify(model)})`);
	};
	/** Ctrl+Enter in the field. */
	const send = async (more: { repeat?: boolean } = {}) => {
		await browser.evaluate(`document.querySelector('${AREA}').focus()`);
		await press("Enter", "Enter", { ctrl: true, ...more });
	};
	/** The key of the run that opened. */
	const opened = async () => {
		await until(`!location.pathname.includes("/project/") && location.pathname.split("/").length === 3`);
		return (await browser.evaluate<string>("location.pathname")).split("/").at(-1)!;
	};
	return { area, openNew, write, startable, click, pick, send, opened };
}
