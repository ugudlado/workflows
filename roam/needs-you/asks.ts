// The one place that knows the words of the `task` workflow (`roam/flow.js` of ugudlado/workflows): which question this
// is, what there is to read, and what each choice sends. A wording that changed makes a plain question, which loses the
// buttons and never sends a wrong word.

import type { Ask, Choice, Comment } from "./choices.ts";

export type Asking = {
	readonly workflow: string;
	readonly phase?: string | undefined;
	readonly question: { readonly text: string };
};

export const WORDS = {
	workflow: "task",
	approvalStep: "approve-plan",
	approval: 'Shall I build this? Answer "yes", "stop", or write what to change.',
	review: "The review of this plan: ",
	separator: "\n\n———\n\n",
	login: 'GitHub is not logged in on the agents\' machine. Log in there with `gh auth login`, then answer "go". Any other answer ends the run.',
	asked: '\n\n("stop" ends the run.)',
	/** The first of what comes next, while a step waits for it. */
	memory: "free memory",
} as const;

// The reason is greedy: it can hold anything, the whole tail too, so the last tail wins.
const NEEDS =
	/^([a-z-]+) needs you: ([\s\S]*)\n\nAnswer "again" to go on with ([a-z-]+), or write what to do there\. Start with "plan:" or another step \(([^()\n]*)\) to go there instead\. "stop" ends the run\.$/;

const MEMORY =
	/^I waited half an hour: the agents' machine has \d+ MB of free memory, and ([a-z-]+) starts with \d+\. Close something there if you can\. Answer "go" to start \1 now, or "stop" to end the run\.$/;

const LOW = /^([a-z-]+) waits: the agents' machine has (\d+) MB of free memory, and \1 starts with (\d+)$/;

export type Low = { readonly free: string; readonly needs: string };

/** The megabytes that were free when the step `phase` last began to wait, and those it starts with. */
export function lowOf(log: readonly string[], phase: string | undefined): Low | undefined {
	const [, , free, needs] = log.map((line) => LOW.exec(line)).findLast((found) => found?.[1] === phase) ?? [];
	return free === undefined || needs === undefined ? undefined : { free, needs };
}

type Some = Pick<Choice, "id" | "label" | "says" | "effect" | "done" | "send"> & Partial<Choice>;
const choice = (one: Some): Choice => ({ needsReason: false, quotes: false, back: [], danger: false, ...one });

const stop = (effect: string): Choice =>
	choice({
		id: "stop",
		label: "Stop the run",
		says: "Ends it here",
		effect,
		done: "Stopped",
		danger: true,
		send: () => "stop",
	});

const send = (effect: string): Choice =>
	choice({
		id: "send",
		label: "Send answer",
		says: "Your own words",
		effect,
		done: "Answered",
		needsReason: true,
		send: ({ note }) => note,
	});

const quoted = ({ quote, text }: Comment): string => `> ${quote.replaceAll("\n", "\n> ")}\n${text}`;

const APPROVAL: readonly Choice[] = [
	choice({
		id: "approve",
		label: "Approve plan",
		says: "Starts the build",
		effect: "The agents build from this plan. Nothing is merged.",
		done: "Approved",
		send: () => "yes",
	}),
	choice({
		id: "changes",
		label: "Request changes",
		says: "A new plan from your reason",
		effect: "A new plan is written from your reason and comments. Nothing is built yet.",
		done: "Asked for changes",
		needsReason: true,
		quotes: true,
		// "plan:" first, so a reason that reads as yes or no is never taken for one.
		send: ({ note, comments }) => `plan: ${[note, ...comments.map(quoted)].filter(Boolean).join("\n\n")}`,
	}),
	stop("Ends the run before anything is built."),
];

function approvalOf(text: string): Ask | undefined {
	const parts = text.split(WORDS.separator);
	const last = parts.at(-1)!;
	if (parts.length < 3 || parts[0] !== WORDS.approval || !last.startsWith(WORDS.review)) return undefined;
	const summary = last.slice(WORDS.review.length);
	// The script makes it one line.
	if (summary.includes("\n")) return undefined;
	return {
		label: "Approve the plan",
		...(summary === "" || summary === "undefined" ? {} : { note: `Review of this plan: ${summary}` }),
		// The plan may hold the separator itself.
		document: parts.slice(1, -1).join(WORDS.separator),
		free: false,
		choices: APPROVAL,
	};
}

function needsOf(text: string, phase: string): Ask | undefined {
	const [, step, , target, steps] = NEEDS.exec(text) ?? [];
	if (step === undefined || step !== phase || target === undefined) return undefined;
	const back = (steps ?? "").split(", ").filter(Boolean);
	const again = choice({
		id: "again",
		label: "Try again",
		says: `Goes on with ${target}`,
		effect: `${target} runs again.`,
		done: "Tried again",
		send: () => "again",
	});
	const elsewhere = choice({
		id: "back",
		label: "Send to a step",
		says: "With your reason",
		effect: "That step runs again with your reason.",
		done: "Sent back",
		needsReason: true,
		back,
		send: ({ note, to }) => `${to}: ${note}`,
	});
	return {
		label: `${step} needs you`,
		document: text,
		free: false,
		choices: [again, ...(back.length === 0 ? [] : [elsewhere]), stop("Ends the run. What it made stays.")],
	};
}

export function askOf({ workflow, phase = "", question: { text } }: Asking): Ask {
	const plain: Ask = {
		label: "A question",
		document: text,
		free: true,
		choices: [send("Sends your words to the run.")],
	};
	if (workflow !== WORDS.workflow) return plain;
	if (phase === WORDS.approvalStep) {
		const approval = approvalOf(text);
		if (approval !== undefined) return approval;
	}
	if (text === WORDS.login)
		return {
			label: "Log in to GitHub",
			document: text,
			free: false,
			choices: [
				choice({
					id: "logged-in",
					label: "I logged in",
					says: "Goes on with the push",
					effect: "The run checks the login again, then pushes.",
					done: "Logged in",
					send: () => "go",
				}),
				stop("Ends the run. Nothing is pushed."),
			],
		};
	const [, starts] = MEMORY.exec(text) ?? [];
	if (starts !== undefined && starts === phase)
		return {
			label: "Little memory left",
			document: text,
			free: false,
			choices: [
				choice({
					id: "start",
					label: "Start anyway",
					says: `Goes on with ${starts}`,
					effect: `${starts} starts now. If the memory runs out, more than this run can stop.`,
					done: "Started",
					send: () => "go",
				}),
				stop("Ends the run. What it made stays."),
			],
		};
	const needs = needsOf(text, phase);
	if (needs !== undefined) return needs;
	if (text.endsWith(WORDS.asked))
		return {
			label: `A question from ${phase || "the agent"}`,
			document: text,
			free: true,
			choices: [
				send('The agent goes on with your answer. The word "stop" ends the run.'),
				stop("Ends the run. What it made stays."),
			],
		};
	return plain;
}
