// Which runs need the person and in which order, and which thread is next. The answers given here
// are kept while the page is open, nowhere else.

import type { RunRow } from "./vendor/thermoloop/extensions/roam/contract.ts";

export const waits = (row: RunRow): boolean => row.state === "waiting" && row.question !== undefined;

/** An answer given here, while the live list may not say so yet. */
export type Sent = {
	readonly question: number;
	readonly label: string;
	readonly at: number;
	/** The list has said for too long that the question is still open: the run needs the person again. */
	readonly lapsed?: true;
};
export type SentRuns = Readonly<Record<string, Sent>>;

/** Whether the request of one of these sessions is for this run: of its own, or of a land of it. */
export const asksIn = (row: RunRow, sessions: ReadonlySet<string>): boolean =>
	sessions.has(row.session) || (row.lands?.some((land) => sessions.has(land.session)) ?? false);

/** Whether the run needs the person: it waits, and not with a question that was just answered here. */
const needs = (row: RunRow, sent: Sent | undefined): boolean =>
	waits(row) && (sent === undefined || sent.lapsed === true || sent.question !== row.question);

/**
 * The runs that need the person, the oldest first, one whose question a chat holds last. `asked`: the sessions where
 * an agent asks something that is not the run's own question.
 */
export const needsOf = (runs: readonly RunRow[], sent: SentRuns, asked: ReadonlySet<string>): readonly RunRow[] =>
	runs
		.filter((row) => needs(row, sent[row.key]) || asksIn(row, asked))
		.toSorted((a, b) => Number(a.held === true) - Number(b.held === true) || a.startedAt - b.startedAt);

/** The answers that the list has caught up with: it no longer says that the run waits with that question. */
export const settled = (sent: SentRuns, runs: readonly RunRow[]): string[] =>
	Object.keys(sent).filter((key) => {
		const row = runs.find((one) => one.key === key);
		return row === undefined || !waits(row) || row.question !== sent[key]!.question;
	});

/** The next run that needs you after `key`, from the top again at the end. */
export function nextNeed(open: readonly { readonly key: string }[], key: string): string | undefined {
	const at = open.findIndex((row) => row.key === key);
	return [...open.slice(at + 1), ...open.slice(0, Math.max(0, at))].find((row) => row.key !== key)?.key;
}

/** The thread `by` rows on from `key`, kept within the list; from one that is not in it, the first or the last. */
export function moved(runs: readonly { readonly key: string }[], key: string, by: number): string | undefined {
	const at = runs.findIndex((row) => row.key === key);
	return at < 0 ? runs.at(by > 0 ? 0 : -1)?.key : runs[Math.max(0, Math.min(runs.length - 1, at + by))]?.key;
}
