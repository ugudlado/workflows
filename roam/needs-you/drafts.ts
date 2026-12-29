// What a person wrote and picked in New thread, per project, while the page is open; and the text of each task that was
// started here, kept on this device: a run does not give its text back, and "Start again" needs it.

import { arr, obj, str } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import type { Picks } from "./models.ts";
import { needsYouPlugin } from "./plugin.ts";

export type Draft = {
	readonly kind: "task" | "chat";
	readonly text: string;
	readonly picks: Picks;
	/** A run is started again, and this device does not have its text. */
	readonly lost?: boolean;
};

export const EMPTY: Draft = { kind: "task", text: "", picks: {} };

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
