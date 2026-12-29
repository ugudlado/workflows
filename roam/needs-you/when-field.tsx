// When a schedule starts: once, on days of the week, or every few hours; and below it the next times that this gives.

import { Button, Dropdown } from "@earendil-works/elanor-react";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./page.module.css";
import { type WhenForm, whenOf } from "./schedule-words.ts";
import { browserZone, type HeldSchedules } from "./use-schedules.ts";
import { DAYS, HOURS, shortDay, timeWords, type When } from "./when.ts";

const REPEATS = [
	{ value: "once", label: "Once" },
	{ value: "days", label: "On days of the week" },
	{ value: "hours", label: "Every few hours" },
];
const EVERY = HOURS.map((hours) => ({ value: String(hours), label: hours === 1 ? "1 hour" : `${hours} hours` }));

function Pick(props: {
	readonly label: string;
	readonly items: readonly { readonly value: string; readonly label: string }[];
	readonly value: string;
	readonly onPick: (value: string) => void;
}) {
	const { label, items, value, onPick } = props;
	return (
		<Dropdown.Root<string> items={items} onValueChange={(next) => next !== null && onPick(next)} value={value}>
			<Dropdown.Trigger aria-label={label} className={styles.pickone}>
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/** The next times of `when` in `zone`, or what is wrong with it; asked anew with each change. */
export function useNext(held: HeldSchedules, when: When | undefined, zone: string) {
	const { overlap } = useAction(held);
	const [got, setGot] = useState<{ readonly times: readonly number[]; readonly problem?: string | undefined }>();
	// The words of it, so that an equal one asks nothing.
	const asked = when === undefined ? undefined : JSON.stringify(when);
	useEffect(() => {
		setGot(undefined);
		if (asked === undefined) return;
		// An old answer never stands over a newer question.
		let current = true;
		void overlap((ctx) => held.plain.next({ when: JSON.parse(asked) as When, zone }, ctx)).then((answer) => {
			if (!current) return;
			setGot(answer.kind === "done" ? answer.value : { times: [], problem: answer.error });
		});
		return () => {
			current = false;
		};
	}, [held, asked, zone, overlap]);
	return got;
}

export function WhenField(props: {
	readonly held: HeldSchedules;
	readonly value: WhenForm;
	readonly onChange: (value: WhenForm) => void;
}) {
	const { held, value, onChange } = props;
	const { repeat, date, at, days, hours } = value;
	const set = (more: Partial<WhenForm>) => onChange({ ...value, ...more });
	const zone = browserZone();
	const when = whenOf(value);
	const next = useNext(held, when, zone);
	const missing =
		repeat === "days" ? (days.length === 0 ? "Pick at least one day." : "Pick a time.") : "Pick a date and a time.";
	const below =
		when === undefined
			? missing
			: (next?.problem ??
				(next && `Next: ${next.times.map((one) => timeWords(one, zone, Date.now())).join(" · ")} (${zone})`));
	return (
		<fieldset className={styles.when}>
			<legend className={styles.hidden}>When</legend>
			<div className={styles.whenline}>
				<Pick
					items={REPEATS}
					label="How often"
					onPick={(next) => set({ repeat: next as WhenForm["repeat"] })}
					value={repeat}
				/>
				{repeat === "once" && (
					// Elanor has no field for a date or a time: these are the browser's own.
					<input
						aria-label="Date"
						className={styles.moment}
						onChange={(event) => set({ date: event.target.value })}
						type="date"
						value={date}
					/>
				)}
				{repeat === "hours" ? (
					<>
						<span>every</span>
						<Pick
							items={EVERY}
							label="Hours"
							onPick={(next) => set({ hours: Number(next) })}
							value={String(hours)}
						/>
					</>
				) : (
					<>
						<span>at</span>
						<input
							aria-label="Time"
							className={styles.moment}
							onChange={(event) => set({ at: event.target.value })}
							type="time"
							value={at}
						/>
					</>
				)}
			</div>
			{repeat === "days" && (
				<fieldset className={styles.days}>
					<legend className={styles.hidden}>Days</legend>
					{DAYS.map((day) => (
						<Button
							aria-pressed={days.includes(day)}
							className={styles.day}
							density="compact"
							hierarchy={days.includes(day) ? "primary" : "secondary"}
							key={day}
							onClick={() => set({ days: DAYS.filter((one) => (one === day) !== days.includes(one)) })}
							type="button"
						>
							{shortDay(day)}
						</Button>
					))}
				</fieldset>
			)}
			<output className={styles.next} data-next="">
				{below}
			</output>
		</fieldset>
	);
}
