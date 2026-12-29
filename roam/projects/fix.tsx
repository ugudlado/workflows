// Fixing a failing project: a new chat with what is wrong already written in it. The person picks where and sends.

import { Button } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { Composer, type ComposerHandle } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useRef } from "react";
import type { Row } from "./board.ts";
import styles from "./page.module.css";

const CONTAINERS = { containers: true } as const;
const nothing = async () => {};

export const promptOf = (row: Row) =>
	`CI is failing on the default branch of ${row.fullName}.\nFailing run: ${row.action.url}\n\nFind the cause, fix it and open a draft pull request. Do not merge it. If you cannot reach the repository, say what is missing.`;

/** Puts the prompt into the new chat's box: the two composers share one draft. */
function Filled({ place, text }: { readonly place: WorkspaceId; readonly text: string }) {
	const filled = useRef(false);
	const fill = useCallback(
		(composer: ComposerHandle | null) => {
			if (composer === null || filled.current) return;
			filled.current = true;
			composer.fill(text);
		},
		[text],
	);
	return (
		<div hidden>
			<Composer draft={`start/${place}`} ref={fill} send={nothing} where={{ workspace: place }} />
		</div>
	);
}

export function FixPanel({ row, onBack }: { readonly row: Row; readonly onBack: () => void }) {
	const places = useRolePlaces(PI_WORKSPACE, CONTAINERS);
	if (places.kind === "loading") return null;
	const projects = places.kind === "ready" ? places.rows.filter(({ kind }) => kind === Project.name) : [];
	const names = [row.name.toLowerCase(), row.fullName.toLowerCase()];
	const match = projects.find(({ name }) => names.includes(name.toLowerCase()));
	// Pi itself when no project matches: every place can be picked from there.
	const place = match?.workspace ?? PI_WORKSPACE;
	return (
		<div className={styles.page}>
			<header className={styles.header}>
				<Button hierarchy="tertiary" onClick={onBack}>
					Back
				</Button>
				<h1>Fix CI in {row.name}</h1>
				<span />
				<a href={row.action.url} target="_blank" rel="noreferrer">
					Failing run
				</a>
			</header>
			{match === undefined && (
				<p role="note">
					Pi has no project named {row.name}. The agent needs a copy of the repository and access to GitHub: pick
					where it works before you send.
				</p>
			)}
			<Filled key={place} place={place} text={promptOf(row)} />
			<StartComposer place={place} />
		</div>
	);
}
