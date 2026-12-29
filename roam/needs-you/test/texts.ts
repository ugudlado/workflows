// The questions of `task`, put together as `flow.js` does.
import { WORDS } from "../asks.ts";

export const approvalQuestion = (plan: string, review: string): string =>
	[WORDS.approval, plan, `${WORDS.review}${review}`].join(WORDS.separator);

export const needsQuestion = (step: string, reason: string, target: string, earlier: readonly string[]): string =>
	`${step} needs you: ${reason}\n\nAnswer "again" to go on with ${target}, or write what to do there. Start with "plan:" or another step (${earlier.join(", ")}) to go there instead. "stop" ends the run.`;

export const agentQuestion = (ask: string): string => `${ask}${WORDS.asked}`;

export const memoryQuestion = (step: string): string =>
	`I waited half an hour: the agents' machine has 700 MB of free memory, and ${step} starts with 2100. Close something there if you can. Answer "go" to start ${step} now, or "stop" to end the run.`;
