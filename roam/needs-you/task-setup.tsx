// What a task needs before it can start, now or on a schedule: the folder, the workflow and the models.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useState } from "react";
import { useLate } from "./late.ts";
import { GROUPS, type Picks, resolveAll } from "./models.ts";
import styles from "./page.module.css";
import type { useRunsList } from "./thermoloop.ts";
import { Runs } from "./vendor/thermoloop/extensions/roam/contract.ts";

const NONE = [] as const;
/** How long the form may wait for what it reads before it says so. */
const SLOW_MS = 6_000;

/** Thermoloop's list of runs, as far as it says what can start in a project. */
export type Starter = NonNullable<
	Extract<ReturnType<typeof useRunsList>["list"], { readonly kind: "ready" }>["held"]["can"]["write"]
>;

export type TaskPlace = {
	/** Why no task can start now, for every project. */
	readonly trouble: string | undefined;
	readonly starter: Starter | undefined;
};

type Offered = "asking" | "yes" | { readonly why: string };

/** Whether the project offers `task`, or why nobody can say. */
function useOffered(starter: Starter | undefined, project: string): Offered {
	const { overlap } = useAction(starter);
	const [offered, setOffered] = useState<Offered>("asking");
	useEffect(() => {
		if (starter === undefined) return;
		let current = true;
		void overlap((ctx) => starter.workflows({ project: project as WorkspaceId }, ctx)).then((got) => {
			if (!current) return;
			if (got.kind === "failed") setOffered({ why: got.error });
			else if (got.value.some(({ name }) => name === "task")) setOffered("yes");
			else setOffered({ why: "This project does not offer the task workflow." });
		});
		return () => {
			current = false;
		};
	}, [starter, project, overlap]);
	return offered;
}

export function useTaskSetup(project: string, none: boolean, task: TaskPlace, picks: Picks) {
	const runs = useHeld(Runs, { workspace: project as WorkspaceId }, NONE);
	const offered = useOffered(task.starter, project);
	const nearest = useNearestDefaults(project as WorkspaceId);
	const models = useSessionModels(project as WorkspaceId, "new");
	const waiting = offered === "asking" || runs.kind === "loading" || nearest.kind === "loading";
	const slow = useLate(waiting, SLOW_MS);

	const location = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	const folder = location?.kind === "folder" ? location.location.folder : undefined;
	// Pi's own start folder is what a task without a project needs: said as a setting of Pi.
	const unfit =
		"In Pi's settings, set the start folder to a Git repository with a commit on main, to start a task without a project.";
	const noFolder = none
		? `Pi has no start folder. ${unfit}`
		: "Sessions of this project start in no folder, so it cannot take a task.";
	const notOffered = typeof offered === "object" ? offered.why : undefined;
	const why =
		task.trouble ??
		(nearest.kind === "ready" && folder === undefined ? noFolder : undefined) ??
		(none && notOffered !== undefined ? `Pi's start folder cannot take a task. ${unfit}` : notOffered);

	const rows = models.kind === "ready" ? models.rows : undefined;
	const all = rows === undefined ? undefined : resolveAll(rows, picks);
	const missing = all === undefined ? [] : GROUPS.flatMap(({ group }) => all[group].why ?? []);
	const lost = [runs, nearest].find(({ kind }) => kind === "failed" || kind === "unavailable");
	const unread =
		lost?.kind === "failed"
			? lost.error
			: lost?.kind === "unavailable"
				? lost.why
				: slow
					? "Pi does not answer. You can start once this can be read."
					: undefined;
	const ready = runs.kind === "ready" && offered === "yes" && folder !== undefined && all !== undefined;
	return { why, runs, folder, models, rows, all, missing, unread, ready };
}

export type TaskSetup = ReturnType<typeof useTaskSetup>;

/** The standard in a line, the three pickers once asked for, and what keeps a start from them. */
export function ModelPicks(props: {
	readonly setup: TaskSetup;
	readonly picks: Picks;
	readonly onPicks: (picks: Picks) => void;
}) {
	const { setup, picks, onPicks } = props;
	const { models, rows, all, missing, unread } = setup;
	const [changing, setChanging] = useState(false);
	const open = changing || Object.keys(picks).length > 0 || missing.length > 0;
	const same = all !== undefined && all.build.name !== undefined && all.build.name === all.review.name;
	return (
		<>
			<div className={styles.standard}>
				<p>Standard: Opus plans, Fable reviews, Sonnet builds</p>
				{!open && (
					<Button density="compact" hierarchy="secondary" onClick={() => setChanging(true)} type="button">
						Change
					</Button>
				)}
			</div>
			{open && (
				<div className={styles.picks}>
					{GROUPS.map(({ group, label }) => (
						<fieldset className={styles.pick} data-pick={group} key={group}>
							<legend>{label}</legend>
							<ModelPicker
								models={rows}
								onChange={(next) => {
									const shown = all?.[group].choice;
									// A level counts only once the person picked one.
									const thinking =
										shown && next.thinking !== shown.thinking ? next.thinking : picks[group]?.thinking;
									onPicks({
										...picks,
										[group]: {
											provider: next.provider,
											model: next.model,
											...(thinking === undefined ? {} : { thinking }),
										},
									});
								}}
								value={all?.[group].choice ?? null}
								variant="field"
							/>
						</fieldset>
					))}
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							setChanging(false);
							onPicks({});
						}}
						type="button"
					>
						Back to standard
					</Button>
				</div>
			)}
			{models.kind === "loading" && <output className={styles.words}>Loading the models…</output>}
			{(models.kind === "failed" || models.kind === "unavailable") && (
				<div className={styles.notice} role="alert">
					<span>The models cannot be read: {models.kind === "failed" ? models.error : models.why}</span>
				</div>
			)}
			{unread !== undefined && (
				<div className={styles.notice} role="alert">
					<span>Cannot tell whether a task can start here: {unread}</span>
				</div>
			)}
			{missing.map((one) => (
				<div className={styles.notice} key={one} role="alert">
					<span>{one}</span>
				</div>
			))}
			{same && (
				<p className={styles.words}>Build and Review use the same model: the review is then less independent.</p>
			)}
		</>
	);
}
