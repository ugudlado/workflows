// The line of a run's steps, its rules, the link to its pull request, and what the live read is left with. Pure.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type Followed, followedOf } from "../follow.ts";
import { agentsOf, lineOf, pullOf, TASK_STEPS } from "../steps.ts";
import type { RunDetail, RunView } from "../vendor/thermoloop/packages/workflows/verbs.ts";

/** One call: its step ("": none, the script never said one), what it is, and for how many seconds; "…" is still running. */
type Call = readonly [phase: string, kind: "agent" | "sh" | "input", seconds: number | "…", question?: string];

const NOW = 1_000_000;

/** A run whose calls ran one after another and ended `NOW`. */
function detail(calls: readonly Call[], run: Partial<RunView> = {}): Followed {
	let at = NOW - calls.reduce((sum, [, , s]) => sum + (s === "…" ? 0 : s), 0) * 1_000;
	const steps = calls.map(([phase, kind, seconds, question], index) => {
		const startedAt = at;
		if (seconds !== "…") at += seconds * 1_000;
		return {
			id: index + 1,
			kind,
			...(phase === "" ? {} : { phase }),
			label: kind,
			state: seconds === "…" ? ("running" as const) : ("done" as const),
			startedAt,
			...(seconds === "…" ? {} : { endedAt: at }),
			...(question === undefined ? {} : { question, answer: "yes" }),
		};
	});
	return followedOf({
		run: {
			key: "k",
			workflow: "task",
			title: "t",
			folder: "/",
			cwd: "/",
			state: "running",
			...(calls.at(-1)?.[0] === "" ? {} : { phase: calls.at(-1)?.[0] ?? "prepare" }),
			startedAt: 0,
			...run,
		},
		steps,
		log: [],
	});
}
const line = (of: Followed) => lineOf(of, NOW).map(({ id, state }) => `${id} ${state}`);

describe("the line of a run", () => {
	it("has the steps of task in order, each with a name, a state and its time", () => {
		const got = lineOf(
			detail([
				["prepare", "sh", 3],
				["plan", "agent", 70],
				["plan-review", "agent", 30],
				["approve-plan", "input", 20],
				["build", "agent", 40],
			]),
			NOW,
		);
		assert.deepEqual(
			got.map(({ name, state, ms }) => [name, state, ms]),
			[
				["Plan", "done", 70_000],
				["Plan review", "done", 30_000],
				["Your approval", "done", 20_000],
				["Build", "working", 40_000],
				["Checks", "todo", undefined],
				["Review", "todo", undefined],
				["Draft pull request", "todo", undefined],
			],
		);
	});

	it("counts the running step's time up to now, and says that it waits for you", () => {
		const of = detail([["approve-plan", "input", "…"]], { state: "waiting" });
		const [at] = lineOf({ ...of, steps: [{ ...of.steps[0]!, startedAt: NOW - 9_000 }] }, NOW);
		assert.deepEqual([at!.state, at!.ms], ["waiting", 9_000]);
	});

	it("shows a step that ran more than once once, with its total time and how often", () => {
		const got = lineOf(
			detail([
				["build", "agent", 10],
				["check", "sh", 1],
				["build", "agent", 5],
				["build", "sh", 2],
				["check", "sh", 4],
			]),
			NOW,
		);
		assert.deepEqual(
			got.filter(({ times }) => times > 0).map(({ id, times, ms }) => [id, times, ms]),
			[
				["build", 2, 17_000],
				["check", 2, 5_000],
			],
		);
	});

	it("counts a new try after a question of the step, and not the wait for a GitHub login", () => {
		const times = (calls: readonly Call[], id: string) =>
			lineOf(detail(calls), NOW).find((one) => one.id === id)!.times;
		const needs = 'build needs you: red\n\nAnswer "again" to go on';
		assert.equal(
			times(
				[
					["build", "agent", 1],
					["build", "input", 1, needs],
					["build", "agent", 1],
				],
				"build",
			),
			2,
		);
		const asked = 'Which port?\n\n("stop" ends the run.)';
		assert.equal(
			times(
				[
					["plan", "agent", 1],
					["plan", "input", 1, asked],
					["plan", "agent", 1],
				],
				"plan",
			),
			2,
		);
		assert.equal(
			times(
				[
					["ship", "sh", 1],
					["ship", "input", 1, "GitHub is not logged in"],
					["ship", "sh", 1],
				],
				"ship",
			),
			1,
		);
	});

	it("has the steps after the current one to come again when the run was sent back", () => {
		const got = line(
			detail([
				["plan", "agent", 1],
				["plan-review", "agent", 1],
				["approve-plan", "input", 1],
				["build", "agent", 1],
				["check", "sh", 1],
				["review", "agent", 1],
				["build", "agent", "…"],
			]),
		);
		assert.deepEqual(got.slice(3), ["build working", "check todo", "review todo", "ship todo"]);
		assert.equal(
			lineOf(
				detail([
					["check", "sh", 1],
					["build", "agent", 1],
				]),
				NOW,
			).find((one) => one.id === "check")!.ms,
			undefined,
		);
	});

	it("does not show a step that a quick change skipped", () => {
		assert.deepEqual(
			line(
				detail([
					["plan", "agent", 1],
					["build", "agent", "…"],
				]),
			),
			["plan done", "build working", "check todo", "review todo", "ship todo"],
		);
		assert.ok(line(detail([["plan", "agent", "…"]])).includes("approve-plan todo"));
	});

	it("shows a step that nobody knows where it ran, under its own name", () => {
		const got = lineOf(
			detail([
				["build", "agent", 1],
				["deploy", "sh", 1],
				["check", "sh", "…"],
			]),
			NOW,
		);
		assert.deepEqual(
			got.map(({ name }) => name),
			["Build", "deploy", "Checks", "Review", "Draft pull request"],
		);
		assert.equal(got[1]!.state, "done");
		assert.equal(
			line(
				detail([
					["build", "agent", 1],
					["deploy", "sh", "…"],
				]),
			)[1],
			"deploy working",
		);
	});

	it("leaves out the steps that an ended run never reached, and says where it failed or stopped", () => {
		const calls: readonly Call[] = [
			["plan", "agent", 1],
			["build", "agent", 1],
		];
		const ended = (run: Partial<RunView>) => line(detail(calls, run));
		assert.deepEqual(ended({ state: "completed", result: { status: "done" } }), ["plan done", "build done"]);
		assert.deepEqual(ended({ state: "completed", result: { status: "stopped" } }), ["plan done", "build stopped"]);
		assert.deepEqual(ended({ state: "completed", result: { status: "blocked" } }), ["plan done", "build failed"]);
		assert.deepEqual(ended({ state: "failed" }), ["plan done", "build failed"]);
		assert.deepEqual(ended({ state: "stopped" }), ["plan done", "build stopped"]);
		// Sent back before it stopped: what ran after is part of the story.
		assert.deepEqual(
			line(
				detail(
					[
						["review", "agent", 1],
						["plan", "input", 1],
					],
					{ state: "completed", result: { status: "stopped" } },
				),
			),
			["plan stopped", "review done"],
		);
	});

	it("has no step for prepare: all is to come while it runs, and nothing when the run ended in it", () => {
		const setting = line(detail([["prepare", "sh", "…"]]));
		assert.equal(setting.length, 7);
		assert.ok(setting.every((one) => one.endsWith("todo")));
		assert.deepEqual(line(detail([["prepare", "sh", 1]], { state: "completed", result: { status: "stopped" } })), []);
	});

	it("has nothing to come after check-answer ran", () => {
		assert.deepEqual(
			line(
				detail([
					["plan", "agent", 1],
					["check-answer", "agent", "…"],
				]),
			),
			["plan done", "check-answer working"],
		);
		assert.deepEqual(
			line(
				detail([
					["plan", "agent", 1],
					["check-answer", "agent", 1],
					["plan", "agent", "…"],
				]),
			),
			["plan working", "check-answer todo"],
		);
		assert.equal(
			lineOf(detail([["check-answer", "agent", 1]]), NOW).find((one) => one.id === "check-answer")!.name,
			"Check of the answer",
		);
	});

	it("says that a step waits for free memory, or for the machine, which is no step to come", () => {
		const calls: readonly Call[] = [
			["build", "agent", 1],
			["review", "sh", "…"],
		];
		const low = { next: ["free memory", "ship"] };
		const at = (run: Partial<RunView>) => lineOf(detail(calls, run), NOW).find(({ id }) => id === "review")!;
		assert.deepEqual(line(detail(calls, low)), ["build done", "review paused", "ship todo"]);
		assert.equal(at(low).waitsFor, "free memory");
		assert.equal(at({ ...low, waitsFor: "mac-mini" }).waitsFor, "mac-mini");
		assert.deepEqual([at({ next: ["ship"] }).state, at({ next: ["ship"] }).waitsFor], ["working", undefined]);
		assert.equal(at({ ...low, state: "waiting" }).state, "waiting");
		// Any other workflow may call a phase so.
		assert.deepEqual(line(detail(calls, { ...low, workflow: "other" })).slice(1, 3), [
			"review working",
			"free memory todo",
		]);
	});

	it("knows why its step last waited for memory", () => {
		const waits = (step: string, free: number) =>
			`${step} waits: the agents' machine has ${free} MB of free memory, and ${step} starts with 2100`;
		const { run, steps } = detail([["review", "sh", "…"]]);
		const low = (log: string[]) => followedOf({ run, steps: steps as never, log }).low;
		assert.deepEqual(low([waits("review", 900), waits("review", 800), waits("build", 700)]), {
			free: "800",
			needs: "2100",
		});
		assert.equal(low([waits("build", 700), "review waits: for something else"]), undefined);
	});

	it("knows the steps to come of another workflow only as Thermoloop says them", () => {
		const calls: readonly Call[] = [
			["one", "sh", 1],
			["two", "sh", "…"],
		];
		assert.deepEqual(line(detail(calls, { workflow: "other", next: ["three"] })), [
			"one done",
			"two working",
			"three todo",
		]);
		assert.deepEqual(line(detail(calls, { workflow: "other" })), ["one done", "two working"]);
	});

	it("shows what ran without a step as one of its own", () => {
		const other = { workflow: "other" };
		const [bare, ...rest] = lineOf(
			detail(
				[
					["", "sh", 2],
					["", "agent", 3],
				],
				other,
			),
			NOW,
		);
		assert.deepEqual(
			[bare?.name, bare?.state, bare?.ms, bare?.calls.length, rest.length],
			["Work", "working", 5_000, 2, 0],
		);
		assert.deepEqual(
			line(
				detail(
					[
						["", "sh", 2],
						["one", "sh", "…"],
					],
					other,
				),
			),
			[" done", "one working"],
		);
		// It has not begun: nothing to show yet.
		const { phase: _none, ...run } = detail([], other).run;
		assert.deepEqual(line({ run, steps: [] }), []);
	});
});

describe("two agents of one step", () => {
	const labelled = (labels: readonly string[], phase = "review") => {
		const of = detail(labels.map((_, at) => [phase, "agent", at + 1]));
		const steps = of.steps.map((step, at) => ({ ...step, label: labels[at]!, conversation: `c${at}` }));
		return { workflow: "task", mark: lineOf({ ...of, steps }, NOW).find(({ id }) => id === phase)! };
	};
	const agents = ({ workflow, mark }: ReturnType<typeof labelled>) =>
		agentsOf(workflow, mark).map(({ name, last }) => `${name} ${last.conversation}`);

	it("gives each one with its last call, in the order of the switch", () => {
		assert.deepEqual(agents(labelled(["verify", "review", "review", "verify"])), ["Code review c2", "Verify c3"]);
	});

	it("gives none for an older run with one, for another step, and for another workflow", () => {
		assert.deepEqual(agents(labelled(["review", "review"])), []);
		assert.deepEqual(agents(labelled(["review", "verify"], "build")), []);
		assert.deepEqual(agents({ ...labelled(["review", "verify"]), workflow: "other" }), []);
	});
});

describe("the link to the draft pull request", () => {
	const URL = "https://github.com/octo/kit.js/pull/12";
	it("is the line that is exactly it, of a task", () => {
		assert.equal(pullOf("task", [`Draft pull request: ${URL}`, "Sound.", "Goal check: 4/4"]), URL);
		for (const [workflow, said] of [
			["other", `Draft pull request: ${URL}`],
			["task", `See Draft pull request: ${URL}`],
			["task", `Draft pull request: ${URL}/files`],
			["task", `Draft pull request: ${URL} and more`],
			["task", "Draft pull request: http://github.com/o/r/pull/1"],
			["task", "Draft pull request: https://github.com.evil.example/o/r/pull/1"],
			["task", "Draft pull request: https://evil.example/o/r/pull/1"],
		] as const)
			assert.equal(pullOf(workflow, [said]), undefined, said);
	});
});

describe("the live read", () => {
	it("has no open question, neither in the run nor in the step that asks it", () => {
		const of = followedOf({
			run: { ...(detail([]).run as RunView), state: "waiting", question: { id: 7, text: "THE OPEN QUESTION" } },
			steps: [
				{
					id: 1,
					kind: "input",
					label: "closed",
					state: "done",
					startedAt: 0,
					endedAt: 1,
					question: "A closed one",
					answer: "yes",
				},
				{
					id: 7,
					kind: "input",
					label: "THE OPEN QUESTION",
					state: "running",
					startedAt: 1,
					question: "THE OPEN QUESTION",
				},
			],
			log: ["x"],
		} satisfies RunDetail);
		assert.equal(JSON.stringify(of).includes("THE OPEN QUESTION"), false);
		assert.deepEqual(of.steps[0]!.asked, { question: "A closed one", answer: "yes" });
		assert.equal("question" in of.run, false);
	});
});

const SRC = process.env.WORKFLOWS_SRC;
describe("task.yaml itself", { skip: SRC === undefined && "set WORKFLOWS_SRC to a checkout of the workflows" }, () => {
	it("still has these steps, in this order", () => {
		const file = [join(SRC!, "task.yaml"), join(SRC!, "roam", "task.yaml")].find(existsSync)!;
		// An agent beside a step is no step of the line: it is one of the two in that step's view.
		const all = [...readFileSync(file, "utf8").matchAll(/^ {2}- id: (\S+)$(?:\n {4}beside: (\S+)$)?/gm)];
		const ids = all.flatMap(([, id, beside]) => (beside === undefined ? [id] : []));
		assert.deepEqual(
			all.flatMap(([, id, beside]) => (beside === undefined ? [] : [[beside, id]])),
			[["review", "verify"]],
		);
		assert.deepEqual(
			TASK_STEPS.map(([id]) => id),
			ids,
		);
	});
});
