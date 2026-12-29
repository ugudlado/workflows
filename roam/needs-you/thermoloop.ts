// What the page and the tile hold of Thermoloop: the live list of its runs.

import { type IdOf, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { RunsKind } from "./vendor/thermoloop/extensions/roam/contract.ts";

const INFO = ["info"] as const;
const RUNS = ["runs"] as const;

/** The page of runs of Thermoloop and its live list. No thing: it is not installed or off, or not for this person. */
export function useRunsList() {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const things = useThings(PI_WORKSPACE, { kind: RunsKind });
	const workspace = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	// SAFETY: the rows of `RunsKind` are its things.
	const thing = things.kind === "ready" ? (things.rows[0]?.thing as IdOf<typeof RunsKind> | undefined) : undefined;
	const list = useThing(RunsKind, workspace ?? PI_WORKSPACE, thing, RUNS);
	return { workspace, things, thing, list };
}
