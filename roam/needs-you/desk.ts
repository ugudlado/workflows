// What the page keeps of each run while it is open, and nowhere else: a pick that was not confirmed, the words and comments
// written so far, a decision on its way or refused. The words stay as a draft; a pick is for the one question it was made at.

import { arr, lit, obj, str, union } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useMemo } from "react";
import { type Armed, type ArmedEvent, armed, type Comment, UNARMED } from "./choices.ts";
import { needsYouPlugin } from "./plugin.ts";
import type { SentRuns } from "./queue.ts";
import type { Shape } from "./threads.ts";

export type RunDesk = {
	/** The question the pick was made at (`askKey`). */
	readonly ask: string;
	readonly armed: Armed;
	readonly comments: readonly Comment[];
	/** The choice on its way to the server; "": none. */
	readonly sending: string;
	/** Why the last decision was not taken; "": it was, or none was made. */
	readonly error: string;
};
export const CLEAR: RunDesk = { ask: "", armed: UNARMED, comments: [], sending: "", error: "" };

export const askKey = (run: string, question: number): string => `${run}:${question}`;

export type DeskEvent =
	| { readonly kind: "armed"; readonly ask: string; readonly event: ArmedEvent }
	/** The pick is no longer what the person looks at: it is dropped. */
	| { readonly kind: "left" }
	| { readonly kind: "comment"; readonly quote: string; readonly text: string }
	| { readonly kind: "uncomment"; readonly id: number }
	| { readonly kind: "sending"; readonly label: string }
	| { readonly kind: "sent" }
	| { readonly kind: "refused"; readonly error: string }
	| { readonly kind: "reread" };

/** The desk as it counts for the question `ask`: a pick made at another is none, the words stay. */
export const deskAt = (desk: RunDesk, ask: string): RunDesk =>
	desk.ask === ask || desk.armed.pick === "" ? desk : { ...desk, armed: { ...desk.armed, pick: "", to: "" } };

export function deskAfter(desk: RunDesk, event: DeskEvent): RunDesk {
	switch (event.kind) {
		case "armed": {
			const next = armed(deskAt(desk, event.ask).armed, event.event);
			return { ...desk, ask: event.ask, armed: next, error: event.event.kind === "pick" ? "" : desk.error };
		}
		case "left":
			return desk.armed.pick === "" ? desk : { ...desk, armed: armed(desk.armed, { kind: "cancel" }) };
		case "comment": {
			const id = Math.max(0, ...desk.comments.map((one) => one.id)) + 1;
			return { ...desk, comments: [...desk.comments, { id, quote: event.quote, text: event.text }] };
		}
		case "uncomment":
			return { ...desk, comments: desk.comments.filter(({ id }) => id !== event.id) };
		case "sending":
			return { ...desk, sending: event.label, error: "" };
		case "sent":
			return CLEAR;
		case "refused":
			return { ...desk, armed: armed(desk.armed, { kind: "cancel" }), sending: "", error: event.error };
		case "reread":
			return { ...desk, error: "" };
	}
}

export type Desks = Readonly<Record<string, RunDesk>>;

/** Kept by the page: a step in its history draws it anew and all is still there; a reload forgets it. */
const kept = plugin(needsYouPlugin.name);
const DesksSlot = kept.pageSlot<Desks>("desks", { initial: {} });
const AnsweredSlot = kept.pageSlot<SentRuns>("answered", { initial: {} });
/** The folded projects, kept on this device. */
const FoldedSlot = kept.pageSlot<readonly string[]>("folded", {
	initial: [],
	stored: { version: 1, schema: arr(str()) },
});

/** How the list is grouped and filtered, kept on this device. */
const ViewSlot = kept.pageSlot<{ group: Shape["group"]; filter: string[] }>("view", {
	initial: { group: "none", filter: [] },
	stored: { version: 1, schema: obj({ group: union([lit("none"), lit("project")]), filter: arr(str()) }) },
});

export function useView() {
	const [view, setView] = usePageSlot(ViewSlot);
	const setGroup = useCallback((group: Shape["group"]) => setView((now) => ({ ...now, group })), [setView]);
	const setFilter = useCallback(
		(filter: ReadonlySet<string>) => setView((now) => ({ ...now, filter: [...filter] })),
		[setView],
	);
	const filter = useMemo(() => new Set(view.filter), [view.filter]);
	return { group: view.group, filter, setGroup, setFilter };
}

export function useFolded(): readonly [ReadonlySet<string>, (place: string) => void] {
	const [folded, setFolded] = usePageSlot(FoldedSlot);
	const fold = useCallback(
		(place: string) =>
			setFolded((now) => (now.includes(place) ? now.filter((one) => one !== place) : [...now, place])),
		[setFolded],
	);
	return [useMemo(() => new Set(folded), [folded]), fold];
}

export function useMemory() {
	const [desks, setDesks] = usePageSlot(DesksSlot);
	const [answered, setAnswered] = usePageSlot(AnsweredSlot);
	const onDesk = useCallback(
		(run: string, event: DeskEvent) => setDesks((now) => ({ ...now, [run]: deskAfter(now[run] ?? CLEAR, event) })),
		[setDesks],
	);
	return { desks, onDesk, answered, setAnswered };
}
