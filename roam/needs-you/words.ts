// Small words that the list and the picked run both say.

import { WORDS } from "./asks.ts";
import type { RunRow } from "./vendor/thermoloop/extensions/roam/contract.ts";

const isPlan = ({ workflow, phase }: RunRow): boolean => workflow === WORDS.workflow && phase === WORDS.approvalStep;

/** Which icon a waiting run gets. */
export function kindOf(row: RunRow): "plan" | "question" | "chat" {
	if (row.held === true) return "chat";
	return isPlan(row) ? "plan" : "question";
}

/** What a waiting run asks, in a few words. The list has no whole question, so this goes by its step. */
export function askedOf(row: RunRow): string {
	const { phase = "" } = row;
	if (row.held === true) return "Its chat has the question";
	if (isPlan(row)) return "Plan to approve";
	return phase === "" ? "Asks a question" : `Asks at ${phase}`;
}

/** How long ago, in one short word. */
export function ago(ms: number): string {
	const minutes = Math.floor(ms / 60_000);
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	return minutes < 1_440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1_440)}d`;
}

/** How long a step took or has run. */
export function spent(ms: number): string {
	const seconds = Math.floor(ms / 1_000);
	if (seconds < 1) return "<1 s";
	if (seconds < 60) return `${seconds} s`;
	const minutes = Math.floor(seconds / 60);
	return minutes < 60 ? `${minutes} min ${seconds % 60} s` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** How a run that ended, ended: `short` is the status of one that did not do what it was asked. */
export function endOf(
	state: RunRow["state"],
	short: string | undefined,
): { readonly word: string; readonly semantic: "positive" | "negative" | "warning" | "neutral" } {
	if (state === "stopped" || short === "stopped") return { word: "Stopped", semantic: "neutral" };
	if (short === "blocked") return { word: "Blocked", semantic: "warning" };
	if (state === "failed") return { word: "Failed", semantic: "negative" };
	if (short !== undefined) return { word: `Ended short: ${short}`, semantic: "warning" };
	return { word: "Done", semantic: "positive" };
}
