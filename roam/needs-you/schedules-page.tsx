// The schedules: all of them by their next time, one with its last starts, and the change of one.

import { Button, IconButton, Modal, SkeletonText, Switch } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, useAction, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useId, useState } from "react";
import { type Changing, type Draft, PrefillSlot } from "./drafts.ts";
import type { Picks } from "./models.ts";
import styles from "./page.module.css";
import { KindControl, ScheduleForm, type ScheduleSend } from "./schedule-form.tsx";
import { formOf, lastWords, lateWords, runOff, sorted, startWords, stoppedWords, type Tone } from "./schedule-words.ts";
import type { Schedule, Start } from "./schedules.ts";
import type { TaskPlace } from "./task-setup.tsx";
import { Tag } from "./thread-list.tsx";
import { browserZone, type HeldSchedules, type Scheduling } from "./use-schedules.ts";
import { timeWords, whenWords } from "./when.ts";

type Named = { readonly id: string; readonly name: string };
type Props = {
	/** `schedules/all`, `schedules/<id>` or `schedules/<id>/change`. */
	readonly at: string;
	readonly scheduling: Scheduling;
	readonly pi: string | undefined;
	readonly projects: readonly Named[];
	readonly narrow: boolean;
	readonly task: TaskPlace;
	/** The changes that are being written, by schedule: the page keeps them until they are saved or cancelled. */
	readonly changing: Map<string, Changing>;
	readonly onBack: () => void;
	readonly onPick: (key: string) => void;
	readonly onNew: () => void;
};

const TONES: Record<Tone, string | undefined> = {
	muted: styles.muted,
	good: styles.good,
	warn: styles.warn,
	bad: styles.bad,
};

/** The project of a schedule; none for Pi's own, "No project". */
const projectOf = ({ place }: Schedule, pi: string | undefined, projects: readonly Named[]) =>
	place === pi ? undefined : (projects.find((one) => one.id === place) ?? { id: place, name: "Gone project" });

const kindWords = ({ kind }: Schedule) => (kind === "task" ? "Task" : "Chat");

function Head(props: {
	readonly title: string;
	readonly meta: string;
	readonly narrow: boolean;
	readonly onBack: () => void;
	readonly children?: ReactNode;
}) {
	return (
		<header className={`${styles.dhead} ${styles.shead}`}>
			{props.narrow && (
				<IconButton aria-label="Back to the list" hierarchy="tertiary" onClick={props.onBack}>
					<ArrowBackIcon />
				</IconButton>
			)}
			<div className={`${styles.grow} ${styles.stitle}`}>
				<h2>{props.title}</h2>
				<p className={styles.meta}>{props.meta}</p>
			</div>
			{props.children}
		</header>
	);
}

function Body({ children }: { readonly children: ReactNode }) {
	return (
		<div className={styles.read}>
			<div className={styles.col}>{children}</div>
		</div>
	);
}

/** On and off. A press that is refused leaves it as it was, and says why through `action`. */
function OnSwitch(props: {
	readonly schedule: Schedule;
	readonly held: HeldSchedules;
	readonly action: ReturnType<typeof useAction>;
}) {
	const { schedule, held, action } = props;
	const { id, name, on } = schedule;
	const control = useId();
	return (
		// Its height is for a finger.
		<label className={styles.switch} htmlFor={control}>
			<Switch.Root
				aria-label={`${name}: on`}
				checked={on}
				disabled={action.pending}
				id={control}
				onCheckedChange={(next) => void action.run((ctx) => held.plain.turn({ id, on: next }, ctx))}
			>
				<Switch.Thumb />
			</Switch.Root>
		</label>
	);
}

function Refusal({ error }: { readonly error: string | undefined }) {
	return (
		error !== undefined && (
			<div className={styles.notice} role="alert">
				<span>Not done. {error}</span>
			</div>
		)
	);
}

function Row(props: Props & { readonly schedule: Schedule; readonly held: HeldSchedules }) {
	const { schedule, held, pi, projects, scheduling } = props;
	const action = useAction(held);
	const starts = scheduling.starts.filter((one) => one.schedule === schedule.id);
	const last = lastWords(schedule, starts);
	const next = schedule.next[0];
	return (
		<li data-schedule={schedule.id}>
			<div className={styles.srow}>
				<button className={styles.row} onClick={() => props.onPick(`schedules/${schedule.id}`)} type="button">
					<span className={styles.grow}>
						<span className={`${styles.sub} ${styles.tagline}`}>
							<Tag project={projectOf(schedule, pi, projects)} />
							<span>{next === undefined ? "Off" : timeWords(next, schedule.zone, Date.now())}</span>
						</span>
						<span className={styles.title}>{schedule.name}</span>
						<span className={styles.kindline}>
							{kindWords(schedule)} · {whenWords(schedule.when)}
						</span>
						<span className={`${styles.kindline} ${TONES[last.tone]}`}>{last.words}</span>
					</span>
				</button>
				<OnSwitch action={action} held={held} schedule={schedule} />
			</div>
			<Refusal error={action.error} />
		</li>
	);
}

function All(props: Props & { readonly held: HeldSchedules }) {
	const { scheduling } = props;
	const schedules = sorted(scheduling.schedules);
	return (
		<>
			<Head meta="In all projects" narrow={props.narrow} onBack={props.onBack} title="Schedules">
				<Button onClick={props.onNew}>New schedule</Button>
			</Head>
			<Body>
				{schedules.length === 0 ? (
					<div className={styles.words}>
						<p>No schedules yet.</p>
						<p>
							Make one with New schedule, or say it in a chat: “every weekday at 9, check the dependencies of
							this project”.
						</p>
					</div>
				) : (
					<>
						<ul className={styles.threads}>
							{schedules.map((schedule) => (
								<Row {...props} key={schedule.id} schedule={schedule} />
							))}
						</ul>
						<p className={styles.words}>
							You can also say it in a chat: “every weekday at 9, check the dependencies of this project”.
						</p>
					</>
				)}
			</Body>
		</>
	);
}

function StartRow(props: { readonly start: Start; readonly zone: string; readonly onPick: (key: string) => void }) {
	const { start, zone, onPick } = props;
	const { words, tone } = startWords(start);
	const { thread, how } = start;
	const late = lateWords(start);
	const said = (
		<span className={styles.grow}>
			<span className={styles.sub}>
				<span>
					{timeWords(start.due, zone, Date.now())}
					{start.byHand && " · Run now"}
				</span>
			</span>
			<span className={`${styles.said} ${TONES[tone]}`}>
				{words}
				{late !== undefined && ` · ${late}`}
			</span>
		</span>
	);
	return (
		<li data-start={start.state}>
			{thread === undefined || how === "gone" ? (
				<div className={styles.plainrow}>{said}</div>
			) : (
				<button className={styles.row} data-thread={thread} onClick={() => onPick(thread)} type="button">
					{said}
				</button>
			)}
		</li>
	);
}

function One(props: Props & { readonly held: HeldSchedules; readonly schedule: Schedule }) {
	const { schedule, held, scheduling, pi, projects, onPick } = props;
	const { id, name, text, when, zone, next, on } = schedule;
	const action = useAction(held);
	const [asking, setAsking] = useState(false);
	const starts = scheduling.starts.filter((one) => one.schedule === id);
	const off = runOff(starts);
	const stopped = stoppedWords(schedule, starts);
	const project = projectOf(schedule, pi, projects);
	return (
		<>
			<Head
				meta={`${kindWords(schedule)} · ${project?.name ?? "No project"}`}
				narrow={props.narrow}
				onBack={props.onBack}
				title={name}
			>
				<div className={styles.deeds}>
					<Button
						disabled={off !== undefined || action.pending}
						hierarchy="secondary"
						onClick={() => void action.run((ctx) => held.plain.run({ id, key: uuidv7() }, ctx))}
					>
						Run now
					</Button>
					<Button hierarchy="secondary" onClick={() => onPick(`schedules/${id}/change`)}>
						Change
					</Button>
					<Button hierarchy="secondary" onClick={() => setAsking(true)} semantic="negative">
						Delete
					</Button>
					<OnSwitch action={action} held={held} schedule={schedule} />
				</div>
			</Head>
			<Body>
				<Refusal error={action.error} />
				{off !== undefined && <p className={styles.words}>{off}</p>}
				<dl className={styles.facts}>
					<dt>What</dt>
					<dd className={styles.text}>{text}</dd>
					<dt>When</dt>
					<dd>
						{whenWords(when)} ({zone})
					</dd>
					<dt>Next</dt>
					<dd>
						{on ? (
							next.map((one) => timeWords(one, zone, Date.now())).join(" · ")
						) : (
							<span className={stopped === undefined ? styles.muted : TONES[stopped.tone]}>
								{stopped === undefined ? "Off" : stopped.words}
								{stopped?.tone === "bad" && ". Turn it on to try again."}
							</span>
						)}
					</dd>
				</dl>
				<h3 className={styles.startshead}>Last starts</h3>
				{starts.length === 0 ? (
					<p className={styles.words}>Not started yet</p>
				) : (
					<ul className={`${styles.threads} ${styles.starts}`}>
						{starts.map((start) => (
							<StartRow key={start.start} onPick={onPick} start={start} zone={zone} />
						))}
					</ul>
				)}
			</Body>
			<Modal.Root onOpenChange={setAsking} open={asking}>
				<Modal.Portal>
					<Modal.Backdrop />
					<Modal.Viewport>
						<Modal.Popup className={styles.dialog}>
							<Modal.Title>Delete “{name}”?</Modal.Title>
							<Modal.Description>It starts nothing any more. Its threads stay.</Modal.Description>
							<Modal.Actions>
								<Button hierarchy="secondary" onClick={() => setAsking(false)}>
									Keep
								</Button>
								<Button
									disabled={action.pending}
									onClick={async () => {
										const got = await action.run((ctx) => held.plain.remove({ id }, ctx));
										setAsking(false);
										if (got.kind === "done") onPick("schedules/all");
									}}
									semantic="negative"
								>
									Delete
								</Button>
							</Modal.Actions>
						</Modal.Popup>
					</Modal.Viewport>
				</Modal.Portal>
			</Modal.Root>
		</>
	);
}

const draftOf = ({ kind, text, when, models }: Schedule): Draft => ({
	kind,
	text,
	picks: (models?.picks ?? {}) as Picks,
	later: true,
	when: formOf(when, Date.now()),
});

/** The same form as New thread's, on a copy of its own: what is being written there stays. */
function Change(props: Props & { readonly held: HeldSchedules; readonly schedule: Schedule }) {
	const { schedule, held, pi, onPick } = props;
	const { id, name, place } = schedule;
	const [now, setNow] = useState(
		() => props.changing.get(id) ?? { draft: draftOf(schedule), revision: schedule.revision },
	);
	const { draft, revision } = now;
	// The page keeps it, so that another thread can be read meanwhile.
	const keep = (next: Changing) => {
		props.changing.set(id, next);
		setNow(next);
	};
	const [prefill, setPrefill] = usePageSlot(PrefillSlot);
	// biome-ignore lint/correctness/useExhaustiveDependencies: what a card hands over is taken once.
	useEffect(() => {
		if (prefill === undefined || !("id" in prefill) || prefill.id !== id) return;
		keep({ draft: prefill.draft, revision: schedule.revision });
		setPrefill(undefined);
	}, [prefill, id, setPrefill]);
	const back = () => {
		props.changing.delete(id);
		onPick(`schedules/${id}`);
	};
	const change = (more: Partial<Draft>) => {
		const last = props.changing.get(id) ?? now;
		keep({ ...last, draft: { ...last.draft, ...more } });
	};
	const send: ScheduleSend = ({ kind, text, when, models }, ctx) =>
		held.plain.change(
			{
				id,
				revision,
				zone: browserZone(),
				name: draft.named?.name ?? name,
				kind,
				text,
				when,
				...(models === undefined ? {} : { models }),
			},
			ctx,
		);
	return (
		<>
			<Head meta={name} narrow={props.narrow} onBack={props.onBack} title="Change schedule" />
			<Body>
				<KindControl kind={draft.kind} none={place === pi} onKind={(kind) => change({ kind })} />
				<ScheduleForm
					cancel={
						<Button hierarchy="secondary" onClick={back} type="button">
							Cancel
						</Button>
					}
					change={change}
					draft={draft}
					held={held}
					key={draft.kind}
					none={place === pi}
					onDone={back}
					place={place}
					send={send}
					task={props.task}
					words={{ confirm: "Save", pending: "Saving…", refused: "Not saved." }}
				/>
			</Body>
		</>
	);
}

export function SchedulesPage(props: Props) {
	const { at, scheduling } = props;
	const { held, why } = scheduling;
	const [, which = "all", change] = at.split("/");
	const schedule = scheduling.schedules.find((one) => one.id === which);
	const content = () => {
		if (held === undefined) return undefined;
		if (which === "all") return <All {...props} held={held} />;
		if (schedule === undefined) return undefined;
		const Of = change === undefined ? One : Change;
		return <Of {...props} held={held} key={which} schedule={schedule} />;
	};
	const shown = content();
	return (
		<section aria-label="Schedules" className={styles.detail}>
			{shown ?? (
				<div className={styles.blank}>
					{scheduling.kind === "loading" ? (
						<output aria-label="Loading" className={styles.loading}>
							<SkeletonText lines={4} />
						</output>
					) : (
						<p>{why ?? "This schedule is gone."}</p>
					)}
					{props.narrow && (
						<Button hierarchy="secondary" onClick={props.onBack}>
							Back to the list
						</Button>
					)}
				</div>
			)}
		</section>
	);
}
