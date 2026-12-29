// The schedules as the page and a card hold them: only an owner of the Pi gets them.

import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { Schedules } from "./schedules.ts";

const READ = ["schedules", "starts"] as const;

/** The zone the page runs in. */
export const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The zone is told once for each load of the page. */
let told = false;

export function useSchedules() {
	const hold = useHeld(Schedules, {}, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	useEffect(() => {
		if (held === undefined || told) return;
		told = true;
		void overlap((ctx) => held.plain.zone({ zone: browserZone() }, ctx));
	}, [held, overlap]);
	return {
		kind: hold.kind,
		held,
		schedules: hold.kind === "ready" ? hold.held.data.schedules : [],
		starts: hold.kind === "ready" ? hold.held.data.starts : [],
		/** Why they cannot be shown. */
		why:
			hold.kind === "failed"
				? hold.error
				: hold.kind === "unavailable"
					? "Only an owner of this Pi can schedule work."
					: undefined,
	};
}

export type Scheduling = ReturnType<typeof useSchedules>;
export type HeldSchedules = NonNullable<Scheduling["held"]>;
