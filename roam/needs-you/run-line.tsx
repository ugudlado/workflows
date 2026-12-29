// The line of a run's steps: each with a mark, a name and its time, pressed to read it. On a phone only the marks show,
// above one line in words. After affectUI's Progress Tracker; no code of it.

import { CheckIcon, CloseIcon, MoreHorizIcon, StopCircleIcon } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./page.module.css";
import type { Mark, MarkState } from "./steps.ts";
import { spent } from "./words.ts";

const SAYS: Record<Exclude<MarkState, "paused">, string> = {
	done: "done",
	working: "working",
	waiting: "waits for you",
	failed: "failed",
	stopped: "stopped",
	todo: "to come",
};

const saysOf = ({ state, waitsFor }: Mark): string => (state === "paused" ? `waits for ${waitsFor}` : SAYS[state]);

function Sign({ state }: { readonly state: MarkState }) {
	if (state === "done") return <CheckIcon />;
	if (state === "working") return <WorkingMark working />;
	if (state === "paused") return <MoreHorizIcon />;
	if (state === "failed") return <CloseIcon />;
	if (state === "stopped") return <StopCircleIcon />;
	return state === "waiting" ? <b>!</b> : null;
}

export function RunLine(props: {
	readonly marks: readonly Mark[];
	/** The step that is read below. */
	readonly shown: string | undefined;
	readonly onPress: (id: string) => void;
}) {
	const { marks, shown, onPress } = props;
	// An ended run that no step is read of: its last one.
	const found = marks.findIndex(({ id }) => id === shown);
	const at = found < 0 && marks.some(({ state }) => state !== "todo") ? marks.length - 1 : found;
	const here = marks[at];
	return (
		<nav aria-label="Steps" className={styles.line}>
			<ol className={styles.steps}>
				{marks.map((mark) => {
					const { id, name, state, ms, times } = mark;
					return (
						<li data-state={state} key={id}>
							<button
								aria-current={state !== "done" && state !== "todo" ? "step" : undefined}
								aria-label={[
									name,
									saysOf(mark),
									times > 1 ? `ran ${times} times` : "",
									ms === undefined ? "" : spent(ms),
								]
									.filter(Boolean)
									.join(", ")}
								aria-pressed={id === shown}
								className={styles.step}
								data-state={state}
								data-step={id}
								disabled={state === "todo"}
								onClick={() => onPress(id)}
								type="button"
							>
								<span className={styles.sign}>
									<Sign state={state} />
								</span>
								<span className={styles.name}>{name}</span>
								<span className={styles.time}>
									{ms === undefined ? "" : spent(ms)}
									{times > 1 ? ` · ${times}×` : ""}
								</span>
							</button>
						</li>
					);
				})}
			</ol>
			<p className={styles.where}>
				{here === undefined
					? "Setting up"
					: [
							`${at + 1} of ${marks.length}`,
							here.name,
							here.state === "done" ? "" : saysOf(here),
							here.ms === undefined ? "" : spent(here.ms),
						]
							.filter(Boolean)
							.join(" · ")}
			</p>
		</nav>
	);
}
