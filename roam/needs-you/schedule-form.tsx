// The form of a schedule: a new one in New thread, and the change of one. What it sends is the caller's.

import { Button, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import { type Context, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { after, type Draft } from "./drafts.ts";
import { requestOf } from "./models.ts";
import styles from "./page.module.css";
import { whenForm, whenOf } from "./schedule-words.ts";
import { type Kind, LIMITS, type TaskModels } from "./schedules.ts";
import { ModelPicks, type TaskPlace, type TaskSetup, useTaskSetup } from "./task-setup.tsx";
import { browserZone, type HeldSchedules } from "./use-schedules.ts";
import { nameOf, type When } from "./when.ts";
import { WhenField } from "./when-field.tsx";

export function KindControl(props: {
	readonly kind: Kind;
	readonly none: boolean;
	readonly onKind: (kind: Kind) => void;
}) {
	const { kind, none, onKind } = props;
	return (
		<SegmentedControl.Root
			aria-label="Kind of thread"
			className={styles.kinds}
			onValueChange={([next]) => next !== undefined && onKind(next as Kind)}
			value={[kind]}
		>
			<SegmentedControl.Item className={styles.kind} value="task">
				<b>Task</b>
				<span>Plan, build, review{none ? ". No pull request" : ", draft PR"}</span>
			</SegmentedControl.Item>
			<SegmentedControl.Item className={styles.kind} value="chat">
				<b>Chat</b>
				<span>Talk with one agent, no fixed steps</span>
			</SegmentedControl.Item>
		</SegmentedControl.Root>
	);
}

export function WhenSwitch(props: { readonly later: boolean; readonly onLater: (later: boolean) => void }) {
	const { later, onLater } = props;
	return (
		<SegmentedControl.Root
			aria-label="Now or on a schedule"
			className={styles.whenswitch}
			onValueChange={([next]) => next !== undefined && onLater(next === "later")}
			value={[later ? "later" : "now"]}
		>
			<SegmentedControl.Item value="now">Now</SegmentedControl.Item>
			<SegmentedControl.Item value="later">On a schedule</SegmentedControl.Item>
		</SegmentedControl.Root>
	);
}

/** What the form hands over, checked: all of a schedule but its name, place and zone. */
export type Written = {
	readonly kind: Kind;
	readonly text: string;
	readonly when: When;
	readonly models?: TaskModels;
};

export type ScheduleSend = (written: Written, ctx: Context) => Promise<string | null>;

type FormProps = {
	readonly draft: Draft;
	readonly change: (more: Partial<Draft>) => void;
	readonly held: HeldSchedules;
	readonly place: string;
	/** Without a project. */
	readonly none: boolean;
	readonly task: TaskPlace;
	/** Between the text and the when. */
	readonly switcher?: ReactNode;
	/** Beside the confirm: "Cancel". */
	readonly cancel?: ReactNode;
	/** The words of the confirm, and of the refusal. */
	readonly words: { readonly confirm: string; readonly pending: string; readonly refused: string };
	readonly send: ScheduleSend;
	readonly onDone: (value: string | null) => void;
};

export function ScheduleForm(props: FormProps) {
	return props.draft.kind === "task" ? <TaskSchedule {...props} /> : <Body {...props} />;
}

function TaskSchedule(props: FormProps) {
	const setup = useTaskSetup(props.place, props.none, props.task, props.draft.picks);
	// As a task now: what keeps one from starting keeps one from being scheduled.
	if (setup.why !== undefined)
		return (
			<>
				<div className={styles.notice} role="alert">
					<span>{setup.why}</span>
				</div>
				{props.switcher}
				{props.cancel}
			</>
		);
	return <Body {...props} setup={setup} />;
}

function Body(props: FormProps & { readonly setup?: TaskSetup }) {
	const { draft, change, held, none, setup, words } = props;
	const { kind, text, picks } = draft;
	const form = draft.when ?? whenForm(Date.now());
	const when = whenOf(form);
	const action = useAction(held);
	const [refused, setRefused] = useState<string>();
	// Also against a second press in the same turn, before the button is drawn anew.
	const sending = useRef(false);
	const ready = when !== undefined && text.trim() !== "" && (setup === undefined || setup.ready);
	const set = (more: Partial<Draft>) => {
		setRefused(undefined);
		change(more);
	};

	const confirm = async () => {
		if (!ready || sending.current) return;
		if (text.length > LIMITS.text)
			return setRefused(`The text is too long: at most ${LIMITS.text.toLocaleString("en")} characters.`);
		let models: TaskModels | undefined;
		if (setup?.all !== undefined) {
			// Against the list as it is at this press.
			const built = requestOf(setup.all);
			if (built.why !== undefined) return setRefused(built.why);
			models = { picks, roles: built.roles, model: built.model } as TaskModels;
		}
		setRefused(undefined);
		sending.current = true;
		const got = await action.run((ctx) =>
			props.send({ kind, text, when, ...(models === undefined ? {} : { models }) }, ctx),
		);
		sending.current = false;
		if (got.kind === "done") props.onDone(got.value);
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
		event.preventDefault();
		if (!event.repeat) void confirm();
	};
	const notDone = refused ?? action.error;

	return (
		<form
			aria-label="Schedule"
			className={styles.form}
			onSubmit={(event) => {
				event.preventDefault();
				void confirm();
			}}
		>
			<TextArea
				aria-label="What to do"
				onKeyDown={onKeyDown}
				onValueChange={(value) => set({ text: value })}
				placeholder={
					kind === "task" ? "What should change? One task, in your own words." : "What should the agent do?"
				}
				rows={5}
				value={text}
			/>
			{props.switcher}
			<WhenField held={held} onChange={(value) => set({ when: value })} value={form} />
			{setup !== undefined && <ModelPicks onPicks={(next) => set({ picks: next })} picks={picks} setup={setup} />}
			{notDone !== undefined && !setup?.missing.includes(notDone) && (
				<div className={styles.notice} data-refused="" role="alert">
					<span>
						{words.refused} {notDone}
					</span>
				</div>
			)}
			<div className={`${styles.send} ${styles.sendboth}`}>
				<p>
					{kind === "chat"
						? "Nobody watches it: the agent has the project's files and commands, as in a chat you start yourself."
						: `The plan waits for your approval, unless the change is small and clear. ${
								none ? "Nothing is pushed." : "It ends in a draft pull request."
							}`}
				</p>
				{/* Together, so that a narrow page wraps both or neither. */}
				<div className={`${styles.deeds} ${styles.confirm}`}>
					{props.cancel}
					<Button disabled={!ready || action.pending} type="submit">
						{action.pending ? words.pending : words.confirm}
					</Button>
				</div>
			</div>
		</form>
	);
}

const NEW = { pending: "Scheduling…", refused: "Not scheduled." } as const;

/** New thread on a schedule. */
export function NewSchedule(props: {
	readonly draft: Draft;
	readonly change: (more: Partial<Draft> | ((now: Draft) => Partial<Draft>)) => void;
	readonly held: HeldSchedules;
	readonly place: string;
	readonly none: boolean;
	readonly task: TaskPlace;
	readonly switcher: ReactNode;
	readonly onScheduled: (id: string) => void;
}) {
	const { draft, change, held, place, onScheduled } = props;
	// The key of what did not arrive yet, by its content: a second try of it makes no second schedule.
	const keys = useRef(new Map<string, string>());
	const send: ScheduleSend = async ({ kind, text, when, models }, ctx) => {
		const content = JSON.stringify([place, kind, text, when, models?.roles]);
		const key = keys.current.get(content) ?? uuidv7();
		keys.current.set(content, key);
		const name = draft.named?.text === text ? draft.named.name : nameOf(text);
		return held.plain.add(
			{
				key,
				place: place as WorkspaceId,
				zone: browserZone(),
				name,
				kind,
				text,
				when,
				...(models === undefined ? {} : { models }),
			},
			ctx,
		);
	};
	return (
		<ScheduleForm
			change={change}
			draft={draft}
			held={held}
			none={props.none}
			onDone={(id) => {
				keys.current.clear();
				change((now) => (now.text === draft.text ? after(now) : {}));
				onScheduled(id as string);
			}}
			place={place}
			send={send}
			switcher={props.switcher}
			task={props.task}
			words={{ ...NEW, confirm: `Schedule ${draft.kind}` }}
		/>
	);
}
