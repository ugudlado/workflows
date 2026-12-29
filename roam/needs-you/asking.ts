// The open requests that the person can answer now, with the session that asks each, read again whenever the inbox
// changes. The read follows `use-waiting.ts` of Threads (MIT, Copyright (c) 2026 Dan Bachelder).

import { type RequestId, RequestInbox } from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { useLate } from "./late.ts";

export type Ask = { readonly session: string; readonly type: string; readonly at: number };

/** A row of the inbox, as far as this page reads it. */
export type AskRow = {
	readonly type: string;
	readonly raisedAt: number;
	readonly conversation?: { readonly session: string } | undefined;
};

/** A request without a conversation was raised by no session: it is nobody's thread. */
export const asksOf = (rows: readonly AskRow[]): Ask[] =>
	rows.flatMap(({ type, raisedAt, conversation }) =>
		conversation === undefined ? [] : [{ session: conversation.session, type, at: raisedAt }],
	);

const NONE: readonly Ask[] = [];
const NOTHING_READ = ["revision"] as const;
const PAGE = 100;
/** How long the inbox may take before the page says that something may be missing. */
const SLOW_MS = 6_000;

export type Asking = {
	/** The last that was read; a later read that fails keeps it. */
	readonly asks: readonly Ask[];
	/** Whether the inbox was read once. */
	readonly read: boolean;
	/** The inbox cannot be read now: chats that ask may be missing. */
	readonly missing: boolean;
};

export function useAsking(): Asking {
	const hold = useHeld(RequestInbox, {}, NOTHING_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asks, setAsks] = useState<readonly Ask[]>();
	const [failed, setFailed] = useState(false);
	// A read that failed is tried again after a reconnect, also with no new revision.
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision or a new connection asks for a new read
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			const rows: AskRow[] = [];
			let after: RequestId | undefined;
			do {
				const page = await held.plain.actionablePage(
					{ limit: PAGE, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				rows.push(...page.rows);
				after = page.next;
			} while (after !== undefined && current);
			return asksOf(rows);
		}).then((got) => {
			if (!current) return;
			setFailed(got.kind !== "done");
			if (got.kind === "done") setAsks(got.value);
		});
		return () => {
			current = false;
		};
	}, [held, revision, connected, overlap]);
	const slow = useLate(asks === undefined, SLOW_MS);
	const missing = slow || failed || hold.kind === "failed" || hold.kind === "unavailable";
	return { asks: asks ?? NONE, read: asks !== undefined, missing };
}
