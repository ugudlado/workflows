// What a person wrote and picked in New thread, per project, while the page is open; what a card hands to it; and the
// text of each task that was started here, kept on this device: a run does not give its text back, and "Start again"
// needs it.

import { arr, obj, str } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import type { Picks } from "./models.ts";
import { needsYouPlugin } from "./plugin.ts";
import type { WhenForm } from "./schedule-words.ts";

export type Draft = {
	readonly kind: "task" | "chat";
	readonly text: string;
	readonly picks: Picks;
	/** A run is started again, and this device does not have its text. */
	readonly lost?: boolean;
	/** On a schedule, not now. */
	readonly later?: boolean;
	/** None: as the form starts. */
	readonly when?: WhenForm | undefined;
	/** The name a card gave the schedule, for as long as its text stays. */
	readonly named?: { readonly name: string; readonly text: string } | undefined;
	/** What was being written when a card took its place: it comes back. */
	readonly behind?: Draft | undefined;
};

/** A schedule that is being changed: as it was opened, so that a change in the meantime is refused, not written over. */
export type Changing = { readonly draft: Draft; readonly revision: number };

/** Names every field: it is laid over the draft before it. */
export const EMPTY: Draft = {
	kind: "task",
	text: "",
	picks: {},
	lost: false,
	later: false,
	when: undefined,
	named: undefined,
	behind: undefined,
};

/** What comes back when the draft is done or dropped: the one that a card took the place of, or an empty one. */
export const after = ({ kind, behind }: Draft): Draft => ({ ...EMPTY, kind, ...behind });

/** What a card hands over to New thread of a project, or to the form that changes a schedule; read once. */
export type Prefill =
	| { readonly place: string; readonly draft: Draft }
	| { readonly id: string; readonly draft: Draft };

export const PrefillSlot = plugin(needsYouPlugin.name).pageSlot<Prefill | undefined>("prefill", {
	initial: undefined,
});

/** How many texts are kept. */
const MOST = 30;

/** The person's own words: a full storage gives them up last. */
const StartedSlot = plugin(needsYouPlugin.name).pageSlot<readonly { key: string; text: string }[]>("started", {
	initial: [],
	stored: { version: 1, schema: arr(obj({ key: str(), text: str() })), evict: "last" },
});

export function useStarted() {
	const [started, setStarted] = usePageSlot(StartedSlot);
	const remember = useCallback(
		(key: string, text: string) =>
			setStarted((now) => [...now.filter((one) => one.key !== key), { key, text }].slice(-MOST)),
		[setStarted],
	);
	const textOf = useCallback((key: string) => started.find((one) => one.key === key)?.text, [started]);
	return { remember, textOf };
}
