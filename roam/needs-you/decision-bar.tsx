// The decision, docked below what there is to read: numbered choices, where to send it, a reason, and one line that says
// what the confirm will do before it does it. A number, a click or a tap only picks; the confirm is a second act.

import { Button, KeyboardKey, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	EditIcon,
	KeyIcon,
	RefreshIcon,
	ReplyIcon,
	StopCircleIcon,
	UndoIcon,
	useKeyMatch,
} from "@earendil-works/pi-roam/v1/web";
import type { ComponentType, KeyboardEvent } from "react";
import { type Ask, pickedOf } from "./choices.ts";
import type { RunDesk } from "./desk.ts";
import { COMMANDS } from "./keys.ts";
import styles from "./page.module.css";

const ICONS: Record<string, ComponentType> = {
	approve: CheckIcon,
	changes: EditIcon,
	stop: StopCircleIcon,
	again: RefreshIcon,
	back: UndoIcon,
	"logged-in": KeyIcon,
};

export function DecisionBar(props: {
	readonly ask: Ask;
	readonly desk: RunDesk;
	/** Nothing may be picked or sent now. */
	readonly locked: boolean;
	readonly narrow: boolean;
	/** The words in the field were written for an earlier question. */
	readonly old: boolean;
	readonly onPick: (id: string, by: "key" | "pointer") => void;
	readonly onTo: (to: string) => void;
	readonly onNote: (note: string) => void;
	readonly onConfirm: (by: "key" | "pointer") => void;
	readonly onCancel: () => void;
}) {
	const { ask, desk, locked, narrow, old, onPick, onTo, onNote, onConfirm, onCancel } = props;
	const { armed, sending, comments } = desk;
	const picked = locked ? undefined : pickedOf(ask, armed);
	const lacks = picked?.needsReason === true && armed.note.trim() === "" && !(picked.quotes && comments.length > 0);
	const writes = ask.free || picked?.needsReason === true;
	const isEscape = useKeyMatch(COMMANDS.escape);
	const isConfirm = useKeyMatch(COMMANDS.written);
	const unsent = picked !== undefined && !picked.quotes && comments.length > 0;
	const density = narrow ? "default" : "compact";
	return (
		<section aria-label={`Decide: ${ask.label}`} className={styles.decide}>
			{/* A free question with one answer has nothing to choose. */}
			{ask.choices.length > 1 && (
				<div className={styles.choices}>
					{ask.choices.map(({ id, label, says, danger }, index) => {
						const Icon = ICONS[id] ?? ReplyIcon;
						return (
							<button
								aria-keyshortcuts={narrow ? undefined : String(index + 1)}
								aria-pressed={picked?.id === id}
								className={styles.choice}
								data-choice={id}
								data-tone={danger ? "negative" : id === "approve" ? "positive" : undefined}
								disabled={locked}
								key={id}
								// A keyboard's press has no pointer behind it, so it needs no double-click guard.
								onClick={(event) => onPick(id, event.detail === 0 ? "key" : "pointer")}
								type="button"
							>
								<Icon />
								<span className={styles.grow}>
									<span className={styles.top}>{label}</span>
									<span className={styles.desc}>{says}</span>
								</span>
								{!narrow && <KeyboardKey aria-hidden="true">{index + 1}</KeyboardKey>}
							</button>
						);
					})}
				</div>
			)}
			{picked !== undefined && picked.back.length > 0 && (
				<div className={styles.sendto}>
					<span>Send to</span>
					<SegmentedControl.Root
						aria-label="Send to"
						density={density}
						onValueChange={([step]) => {
							// A press on the picked one takes it off; one step always is.
							if (step !== undefined) onTo(step);
						}}
						value={[armed.to]}
					>
						{picked.back.map((step) => (
							<SegmentedControl.Item key={step} value={step}>
								{step}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				</div>
			)}
			{writes && (
				<TextArea
					aria-label={ask.free ? "Your answer" : "Reason"}
					className={styles.reason}
					data-reason=""
					disabled={locked}
					onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
						if (isEscape(event.nativeEvent)) {
							event.preventDefault();
							event.currentTarget.blur();
						} else if (isConfirm(event.nativeEvent)) {
							event.preventDefault();
							if (!event.repeat) onConfirm("key");
						}
					}}
					onValueChange={(note: string) => onNote(note)}
					placeholder={ask.free ? "Your answer" : "Why, or what to change"}
					rows={ask.free ? 3 : 2}
					value={armed.note}
				/>
			)}
			<div className={styles.hint}>
				<p aria-live="polite" className={styles.say}>
					{sending !== "" ? (
						`Sending: ${sending}…`
					) : picked === undefined ? (
						<span className={styles.muted}>
							{ask.free ? "Write your answer." : "Pick a choice, then confirm."} Nothing is sent before you
							confirm.
						</span>
					) : lacks ? (
						<>
							<b>{picked.label}</b> needs a reason{picked.quotes ? " or a comment" : ""}.
						</>
					) : (
						<>
							<b>{picked.label}:</b> {picked.effect}
							{unsent && " Your comments are not sent."}
							{old && " This draft is from an earlier question."}
						</>
					)}
				</p>
				{picked !== undefined && (
					<span className={styles.go}>
						<Button
							data-confirm=""
							disabled={lacks}
							hierarchy="primary"
							onClick={() => onConfirm("pointer")}
							onKeyDown={(event: KeyboardEvent) => {
								// A key held down since the pick presses nothing.
								if (event.repeat) event.preventDefault();
							}}
							semantic={picked.danger ? "negative" : picked.id === "approve" ? "positive" : "neutral"}
						>
							{picked.id === "send" ? picked.label : `Confirm: ${picked.label}`}
						</Button>
						{armed.pick !== "" && (
							<Button hierarchy="tertiary" onClick={onCancel}>
								Cancel
							</Button>
						)}
					</span>
				)}
			</div>
		</section>
	);
}
