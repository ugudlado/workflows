// The line of a run: its steps in order, each with a state and its time. `task` says the steps
// to come only once it has waited for memory, so those of `task` are known here. A step that nobody knows still shows: a changed workflow makes the line less
// complete and never wrong.

import { WORDS } from "./asks.ts";
import type { Followed, Step } from "./follow.ts";
import type { RunView } from "./vendor/thermoloop/packages/workflows/verbs.ts";

/** "waiting": for the person. "paused": for something else, and it goes on by itself. */
export type MarkState = "done" | "working" | "waiting" | "paused" | "failed" | "stopped" | "todo";

export type Mark = {
	/** The phase. */
	readonly id: string;
	readonly name: string;
	readonly state: MarkState;
	/** What it waits for, when it is paused. */
	readonly waitsFor?: string;
	/** All its runs together; none: it is to come. */
	readonly ms: number | undefined;
	/** How often it ran. */
	readonly times: number;
	readonly calls: readonly Step[];
};

/** `task.yaml`'s steps, in its order; a test holds them against it. */
export const TASK_STEPS: readonly (readonly [id: string, name: string])[] = [
	["plan", "Plan"],
	["check-answer", "Check of the answer"],
	["plan-review", "Plan review"],
	["approve-plan", "Your approval"],
	["build", "Build"],
	["check", "Checks"],
	["review", "Review"],
	["ship", "Draft pull request"],
];
/** The agents of a step of `task` that has two at once, by the role that labels their calls. */
const AT_ONCE: Readonly<Record<string, readonly (readonly [role: string, name: string])[]>> = {
	review: [
		["review", "Code review"],
		["verify", "Verify"],
	],
};
/** It shows only when it ran, and nothing is to come after it. */
const ASIDE = "check-answer";
/** The run's setting up, which is no step of the line. */
const SETUP = "prepare";
/** What ran before the script named a step, or in one that names none: a step of its own, first in the line. */
const BARE = "";

/** The phase the run is at; none: it sets up. */
const phaseOf = ({ run, steps }: Followed): string | undefined =>
	run.phase === SETUP ? undefined : (run.phase ?? (steps.length > 0 ? BARE : undefined));

/** What a run that goes on waits for, other than the person: its machine, or free memory there; none: it works. */
export function pauseOf(run: Pick<RunView, "workflow" | "state" | "waitsFor" | "next">): string | undefined {
	if (run.state !== "running") return undefined;
	const memory = run.workflow === WORDS.workflow && run.next?.[0] === WORDS.memory;
	return run.waitsFor ?? (memory ? WORDS.memory : undefined);
}

type Spans = { calls: Step[]; times: number; ms: number };

/** Whether `next` is a new try of the step that asked at `asked`: an agent's question, or "<step> needs you". */
const triesAgain = (asked: Step, next: Step): boolean =>
	asked.kind === "input" &&
	asked.asked !== undefined &&
	(asked.asked.question.endsWith(WORDS.asked) ||
		asked.asked.question.startsWith(`${asked.phase} needs you: `) ||
		next.kind === "agent");

/** What each phase that ran did: its calls, how often it ran and how long, in the order they were first seen. */
function ranOf(detail: Followed, now: number): Map<string, Spans> {
	const { run, steps } = detail;
	const goes = run.state === "running" || run.state === "waiting";
	const current = phaseOf(detail);
	// The runs of a phase one after another: each is one stretch of calls.
	const stretches: Step[][] = [];
	for (const step of steps.toSorted((a, b) => a.id - b.id)) {
		if (step.phase === SETUP) continue;
		const before = stretches.at(-1)?.at(-1);
		if (before === undefined || before.phase !== step.phase || triesAgain(before, step)) stretches.push([step]);
		else stretches.at(-1)!.push(step);
	}
	const ran = new Map<string, Spans>();
	const add = (phase: string, calls: readonly Step[], ms: number) => {
		const got = ran.get(phase) ?? { calls: [], times: 0, ms: 0 };
		ran.set(phase, { calls: [...got.calls, ...calls], times: got.times + 1, ms: got.ms + ms });
	};
	const endOf = (step: Step) => step.endedAt ?? run.endedAt ?? now;
	const lastPhase = stretches.length === 0 ? undefined : (stretches.at(-1)![0]!.phase ?? BARE);
	for (const [at, calls] of stretches.entries()) {
		const phase = calls[0]!.phase ?? BARE;
		const open = goes && at === stretches.length - 1 && phase === current;
		add(phase, calls, (open ? now : Math.max(...calls.map(endOf))) - Math.min(...calls.map((one) => one.startedAt)));
	}
	// A phase that has begun and has no call yet: it runs from where the last call ended.
	if (current !== undefined && current !== lastPhase) {
		const since = stretches.at(-1)?.map(endOf);
		add(current, [], goes && since !== undefined ? now - Math.max(...since) : 0);
	}
	return ran;
}

export function lineOf(detail: Followed, now: number): Mark[] {
	const { run } = detail;
	const goes = run.state === "running" || run.state === "waiting";
	const current = phaseOf(detail);
	const ran = ranOf(detail, now);
	const known = run.workflow === WORDS.workflow ? TASK_STEPS : [];
	const names = new Map(known);
	const order = known.map(([id]) => id);
	// A phase that nobody knows goes after the one that ran before it.
	let after = -1;
	for (const id of ran.keys()) {
		const at = order.indexOf(id);
		if (at >= 0) after = at;
		else order.splice(++after, 0, id);
	}
	const pause = pauseOf(run);
	// Free memory is no step of `task`.
	const next = (run.next ?? []).filter((id) => known.length === 0 || id !== WORDS.memory);
	if (goes) for (const id of next) if (!order.includes(id)) order.push(id);
	// -1: it is setting up, and all is to come.
	const cursor = current === undefined ? -1 : order.indexOf(current);
	const answerAt = ran.has(ASIDE) ? order.indexOf(ASIDE) : order.length;
	const result = (run.result as { status?: unknown } | null | undefined)?.status;
	const ended =
		run.state === "stopped" || result === "stopped"
			? "stopped"
			: run.state === "failed" || result === "blocked"
				? "failed"
				: "done";
	const state = (id: string, at: number): MarkState | undefined => {
		if (!goes) return !ran.has(id) ? undefined : id === current ? ended : "done";
		if (at === cursor) return run.state === "waiting" ? "waiting" : pause === undefined ? "working" : "paused";
		if (at < cursor) return ran.has(id) ? "done" : undefined;
		return at > answerAt || (id === ASIDE && !ran.has(id)) ? undefined : "todo";
	};
	return order.flatMap((id, at) => {
		const is = state(id, at);
		if (is === undefined) return [];
		const got = is === "todo" ? undefined : ran.get(id);
		return [
			{
				id,
				name: names.get(id) ?? (id === BARE ? "Work" : id),
				state: is,
				...(is === "paused" && pause !== undefined ? { waitsFor: pause } : {}),
				ms: got?.ms,
				times: got?.times ?? 0,
				calls: got?.calls ?? [],
			},
		];
	});
}

/** The name of the step `phase` of a run of `workflow`. */
export const nameOf = (workflow: string, phase: string): string =>
	(workflow === WORDS.workflow ? TASK_STEPS.find(([id]) => id === phase)?.[1] : undefined) ?? phase;

export type Agent = {
	readonly role: string;
	readonly name: string;
	/** Its last call. */
	readonly last: Step;
};

/** The agents that worked at the same time in a step, each with its last call; none: the step had one, or none. */
export function agentsOf(workflow: string, mark: Mark): Agent[] {
	const roles = (workflow === WORDS.workflow ? AT_ONCE[mark.id] : undefined) ?? [];
	const all = roles.flatMap(([role, name]) => {
		const last = mark.calls.findLast((one) => one.kind === "agent" && one.label === role);
		return last === undefined ? [] : [{ role, name, last }];
	});
	return all.length > 1 ? all : [];
}

const PULL = /^Draft pull request: (https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+)$/;

/** The draft pull request of a `task` that ended: the line of its report that says exactly that. */
export function pullOf(workflow: string, report: readonly string[]): string | undefined {
	if (workflow !== WORDS.workflow) return undefined;
	return report.map((line) => PULL.exec(line)?.[1]).find((url) => url !== undefined);
}
