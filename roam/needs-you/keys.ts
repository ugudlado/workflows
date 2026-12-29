// The page's keys. Each is a command of Pi's, so a person may change it, and text fields keep their keys.

import { int, type MessageData, obj } from "@earendil-works/pi-roam/v1";
import { type Command, useCommand } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { messages } from "./messages.ts";
import { needsYouPlugin } from "./plugin.ts";

// No key repeats: a held-down one never decides, and never passes over chats that it would mark read.
const named = (short: string, title: MessageData, key: string): Command => ({
	id: needsYouPlugin.id(short),
	title,
	keys: [key],
});

export const COMMANDS = {
	newThread: named("new-thread", messages.message("keyNew"), "n"),
	down: named("down", messages.message("keyDown"), "j"),
	up: named("up", messages.message("keyUp"), "k"),
	enter: named("enter", messages.message("keyEnter"), "enter"),
	// From the reason field, which keeps plain Enter for a new line.
	written: named("written", messages.message("keyWritten"), "mod+enter"),
	escape: named("back", messages.message("keyBack"), "escape"),
	reason: named("reason", messages.message("keyReason"), "r"),
} as const;

const Nth = obj({ n: int({ min: 1, max: 9 }) });
export const PICK: Command<{ readonly n: number }> = {
	id: needsYouPlugin.id("pick"),
	title: messages.message("keyPick"),
	args: Nth,
	keys: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ key: String(n), args: { n } })),
};

/** Whether focus is on a control that Enter presses itself. The picked run's row is not one: there Enter confirms. */
function useOnControl(): boolean {
	const [on, setOn] = useState(false);
	useEffect(() => {
		const look = () =>
			setOn(
				document.activeElement?.matches("button:not([data-run][aria-current]), a, summary, [role^=menuitem]") ===
					true,
			);
		document.addEventListener("focusin", look);
		document.addEventListener("focusout", look);
		return () => {
			document.removeEventListener("focusin", look);
			document.removeEventListener("focusout", look);
		};
	}, []);
	return on;
}

export type KeyHandlers = {
	readonly down: () => void;
	readonly up: () => void;
	readonly back: (() => void) | undefined;
	readonly enter: (() => void) | undefined;
	readonly reason: (() => void) | undefined;
	readonly pick: ((n: number) => void) | undefined;
};

export function useKeys({ down, up, back, enter, reason, pick }: KeyHandlers): void {
	const onControl = useOnControl();
	useCommand(COMMANDS.down, down);
	useCommand(COMMANDS.up, up);
	useCommand(COMMANDS.escape, back);
	useCommand(COMMANDS.enter, onControl ? undefined : enter);
	useCommand(COMMANDS.reason, reason);
	useCommand(PICK, pick === undefined ? undefined : ({ n }) => pick(n));
}
