// The projects of this Pi and the chats in them: the sessions that are direct children of a project, or of Pi. A list
// that fails keeps what it read.

import { PI_WORKSPACE, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeldEach, useRolePlaces, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo, useRef } from "react";
import { useLate } from "./late.ts";
import type { Chat, Project as Named } from "./threads.ts";

const INFO = ["info"] as const;
const CHILDREN = ["children"] as const;
const CONTAINERS = { containers: true } as const;
/** How long the lists may take before the page shows what it has and says that something is missing. */
const SLOW_MS = 6_000;

export type Places = {
	/** Pi's own workspace: "No project". */
	readonly pi: string | undefined;
	readonly projects: readonly Named[];
	readonly chats: readonly Chat[];
	/** The projects and each one's chats were read once, or cannot be. */
	readonly read: boolean;
	/** A list cannot be read. */
	readonly failed: boolean;
};

export function usePlaces(): Places {
	const info = useWorkspace(PI_WORKSPACE, INFO);
	const pi = info.kind === "ready" ? info.held.data.info.workspace : undefined;
	const places = useRolePlaces(PI_WORKSPACE, CONTAINERS);
	const lastProjects = useRef<readonly Named[]>(undefined);
	const projects = useMemo(() => {
		if (places.kind === "ready")
			lastProjects.current = places.rows
				.filter(({ kind }) => kind === Project.name)
				.map(({ workspace, name }) => ({ id: workspace, name }));
		return lastProjects.current;
	}, [places]);
	const ids = useMemo(
		() => (pi === undefined || projects === undefined ? [] : [pi, ...projects.map(({ id }) => id as WorkspaceId)]),
		[pi, projects],
	);
	const params = useMemo(() => ids.map((workspace) => ({ workspace })), [ids]);
	const holds = useHeldEach(Workspace, params, CHILDREN);
	const lastChats = useRef(new Map<string, readonly Chat[]>());
	const chats = useMemo(
		() =>
			ids.flatMap((place, at) => {
				const hold = holds[at];
				if (hold?.kind === "ready")
					lastChats.current.set(
						place,
						hold.held.data.children.rows.flatMap(({ kind, workspace, name, presence }) =>
							kind === SessionWorkspace.name && presence.kind === "present"
								? [{ session: workspace, place, title: name, mark: markOf(presence), at: presence.touchedAt }]
								: [],
						),
					);
				return lastChats.current.get(place) ?? [];
			}),
		[ids, holds],
	);
	const lost = (kind: string) => kind === "failed" || kind === "unavailable";
	const failed = lost(info.kind) || lost(places.kind) || holds.some((hold) => lost(hold.kind));
	const read = ids.length > 0 && holds.every((hold) => hold.kind !== "loading");
	const settled = read || lost(info.kind) || lost(places.kind);
	// A read that never ends says nothing: it must not hold the whole page back.
	const slow = useLate(!settled, SLOW_MS);
	return { pi, projects: projects ?? [], chats, read: settled || slow, failed: failed || slow };
}
