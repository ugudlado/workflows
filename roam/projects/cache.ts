// The last board read, kept for a few minutes: every open page asks, GitHub is asked once.

import { type Board, rowsOf } from "./board.ts";
import { type Fetch, readRepos, type Settings } from "./github.ts";

export const KEEP_MS = 5 * 60_000;
/** Refresh asks GitHub again no sooner than this: its limit is per hour. */
export const FLOOR_MS = 60_000;

export function boardCache(fetch: Fetch, settings: () => Promise<Settings>, now: () => number = Date.now) {
	let held: { at: number; board: Board } | undefined;
	let reading: Promise<Board> | undefined;
	const read = async (): Promise<Board> => {
		const at = now();
		const { repos, troubles } = await readRepos(fetch, await settings(), at);
		const board = { rows: rowsOf(repos, at), readAt: new Date(at).toISOString(), troubles };
		// A read that got nothing is not kept: the next look tries again.
		if (board.rows.length === 0 && troubles.length > 0) return held ? { ...held.board, troubles } : board;
		held = { at, board };
		return board;
	};
	return async (fresh: boolean): Promise<Board | "no token"> => {
		const now_ = await settings();
		// A file that is not used still has to be said: that board has no rows and a trouble.
		if (now_.tokens.length === 0 && !now_.troubles?.length) return "no token";
		if (held !== undefined && now() - held.at < (fresh ? FLOOR_MS : KEEP_MS)) return held.board;
		reading ??= read().finally(() => {
			reading = undefined;
		});
		return reading;
	};
}
