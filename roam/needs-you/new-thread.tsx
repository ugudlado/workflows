// New thread: a task or a chat, now or on a schedule, in a project or without one, and below it all threads there.

import { Button, IconButton, Menu, TextArea } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, ExpandMoreIcon, useAction, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { after, type Draft, PrefillSlot } from "./drafts.ts";
import { keyOf, type Picks, requestOf } from "./models.ts";
import styles from "./page.module.css";
import { KindControl, NewSchedule, WhenSwitch } from "./schedule-form.tsx";
import { ModelPicks, type TaskPlace, useTaskSetup } from "./task-setup.tsx";
import { ThreadRow } from "./thread-list.tsx";
import type { Thread } from "./threads.ts";
import type { Scheduling } from "./use-schedules.ts";
import { CARD_CHARS } from "./vendor/thermoloop/extensions/roam/contract.ts";

export type StartPlace = TaskPlace & {
	/** The key of each start that did not work yet, by project, text and models. */
	readonly keys: Map<string, string>;
	/** `stayed`: the person did nothing else in the form since the press. */
	readonly onStarted: (key: string, text: string, stayed: boolean) => void;
};

export type Place = { readonly id: string; readonly name: string };

export function ProjectPage(props: {
	/** The project in the heading; Pi's own id is "No project". */
	readonly project: string;
	/** None: not known yet, so nothing is offered without a project. */
	readonly pi: string | undefined;
	/** The projects, by name. */
	readonly projects: readonly Place[];
	/** All threads of the project, those that need the person first. */
	readonly threads: readonly Thread[];
	readonly narrow: boolean;
	/** What is written now; the page keeps it. */
	readonly draft: RefObject<Draft>;
	readonly task: StartPlace;
	/** None held: the page is as without schedules. */
	readonly schedules: Scheduling;
	readonly onScheduled: (id: string) => void;
	readonly onProject: (project: string) => void;
	readonly onNewProject: () => void;
	readonly onChat: (session: SessionId) => void;
	readonly onBack: () => void;
	readonly onPick: (key: string) => void;
}) {
	const { project, pi, projects, threads, narrow, task, schedules, onProject, onChat, onBack, onPick } = props;
	const [draft, setDraft] = useState(props.draft.current);
	// Over what is written now, not over what was when a slow answer was asked for.
	const change: Change = (more) => {
		const now = props.draft.current;
		const next = { ...now, ...(typeof more === "function" ? more(now) : more) };
		props.draft.current = next;
		setDraft(next);
	};
	const { kind } = draft;
	const { held } = schedules;
	const later = draft.later === true;
	const [prefill, setPrefill] = usePageSlot(PrefillSlot);
	// What a card hands over is taken once; `change` writes over what is there now.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `change` is new with each render and reads only refs.
	useEffect(() => {
		if (prefill === undefined || !("place" in prefill) || prefill.place !== project) return;
		change((now) => ({ ...prefill.draft, ...(now.text.trim() === "" ? {} : { behind: now.behind ?? now }) }));
		setPrefill(undefined);
	}, [prefill, project, setPrefill]);
	const switcher = (held !== undefined || later) && (
		<WhenSwitch later={later} onLater={(next) => change({ later: next })} />
	);
	const none = project === pi;
	const name = none ? "No project" : (projects.find((one) => one.id === project)?.name ?? "");
	// Once made, the chat's box stays, hidden: what was written in it is kept.
	const [chatted, setChatted] = useState(kind === "chat");
	if (kind === "chat" && !chatted) setChatted(true);
	const menu = (
		<Menu.Root>
			<Menu.Trigger render={<button aria-label={`Project: ${name}`} className={styles.whereto} type="button" />}>
				<span>{name}</span>
				<ExpandMoreIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="center" sideOffset={4}>
					<Menu.Popup data-where-menu="">
						{[...projects, ...(pi === undefined ? [] : [{ id: pi, name: "No project" }])].map((one) => (
							<Menu.Item
								aria-checked={one.id === project}
								key={one.id}
								onClick={() => onProject(one.id)}
								role="menuitemradio"
							>
								{one.name}
							</Menu.Item>
						))}
						<Menu.Separator />
						<Menu.Item onClick={props.onNewProject}>New project</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
	return (
		<section aria-label={`New thread: ${name}`} className={styles.detail}>
			<header className={styles.dhead}>
				{narrow && (
					<IconButton aria-label="Back to the list" hierarchy="tertiary" onClick={onBack}>
						<ArrowBackIcon />
					</IconButton>
				)}
				<div className={styles.grow}>
					<h2>New thread</h2>
					<p className={styles.meta}>{none ? "Without a project" : `In ${name}`}</p>
				</div>
			</header>
			<div className={styles.read}>
				<div className={styles.col}>
					<div className={styles.ask}>
						{none ? (
							<>
								<h3>What should we work on?</h3>
								{menu}
							</>
						) : (
							<>
								<h3>
									What should we do in <span className={styles.asked}>{menu}?</span>
								</h3>
								{pi !== undefined && (
									<button className={styles.without} onClick={() => onProject(pi)} type="button">
										or start without a project
									</button>
								)}
							</>
						)}
					</div>
					<KindControl kind={kind} none={none} onKind={(next) => change({ kind: next })} />
					{draft.behind !== undefined && (
						<p className={styles.words}>
							What you were writing is kept.{" "}
							<button className={styles.without} onClick={() => change(after)} type="button">
								Go back to it
							</button>
						</p>
					)}
					{later && held === undefined && (
						// Never the form that starts it now in its place.
						<>
							{switcher}
							<p className={styles.words}>{schedules.why ?? "Loading…"}</p>
						</>
					)}
					{later && held !== undefined && (
						<NewSchedule
							change={change}
							draft={draft}
							held={held}
							key={project}
							none={none}
							onScheduled={props.onScheduled}
							place={project}
							switcher={switcher}
							task={task}
						/>
					)}
					{!later && kind === "task" && (
						// Anew for each project: a start goes to the one in the heading, or nowhere.
						<TaskForm
							change={change}
							draft={draft}
							key={project}
							none={none}
							project={project}
							switcher={switcher}
							task={task}
						/>
					)}
					{chatted && (
						<div className={styles.chatstart} hidden={kind !== "chat" || later}>
							<StartComposer onStarted={onChat} place={project as WorkspaceId} />
						</div>
					)}
					{kind === "chat" && !later && switcher}
					<h3>All threads here ({threads.length})</h3>
					{threads.length === 0 ? (
						<p className={styles.words}>No threads yet</p>
					) : (
						<ul className={styles.threads}>
							{threads.map((thread) => (
								<ThreadRow key={thread.key} onPick={onPick} open={false} thread={thread} />
							))}
						</ul>
					)}
				</div>
			</div>
		</section>
	);
}

/** Changes the draft; a function gets the draft as it is now. */
type Change = (more: Partial<Draft> | ((now: Draft) => Partial<Draft>)) => void;

function TaskForm(props: {
	readonly project: string;
	/** Without a project: Pi's own start folder, and nothing is pushed. */
	readonly none: boolean;
	readonly draft: Draft;
	readonly task: StartPlace;
	readonly change: Change;
	/** "Now / On a schedule", where the schedules can be held. */
	readonly switcher: ReactNode;
}) {
	const { project, none, draft, task, change, switcher } = props;
	const { text, picks } = draft;
	const setup = useTaskSetup(project, none, task, picks);
	const { why, runs, folder, all, missing, ready } = setup;
	const action = useAction(runs.kind === "ready" ? runs.held : undefined);
	const [refused, setRefused] = useState<string>();
	// Also against a second press in the same turn, before the button is drawn anew.
	const sending = useRef(false);
	if (why !== undefined)
		return (
			<div className={styles.notice} role="alert">
				<span>{why}</span>
			</div>
		);

	const set = (next: Picks) => {
		setRefused(undefined);
		change({ picks: next });
	};

	const start = async () => {
		if (!ready || all === undefined || folder === undefined || runs.kind !== "ready") return;
		if (sending.current || text.trim() === "") return;
		if (text.length > CARD_CHARS.text)
			return setRefused(`The text is too long: at most ${CARD_CHARS.text.toLocaleString("en")} characters.`);
		// Against the list as it is at this press.
		const built = requestOf(all);
		if (built.why !== undefined) return setRefused(built.why);
		const { roles, model } = built;
		const signature = JSON.stringify([project, text, roles]);
		const key = task.keys.get(signature) ?? keyOf(text, uuidv7());
		task.keys.set(signature, key);
		setRefused(undefined);
		sending.current = true;
		const got = await action.run((ctx) =>
			runs.held.plain.start(
				{
					request: {
						key,
						workflow: "task",
						cwd: folder,
						// Without a project the change stays on this machine: the workflow fetches and pushes nothing.
						args: { task: text, ...(none ? { local: true } : {}) },
						roles,
					},
					model,
				},
				ctx,
			),
		);
		sending.current = false;
		if (got.kind !== "done") return;
		task.keys.delete(signature);
		// What was written or picked since the press stays.
		let stayed = true;
		change((now) => {
			stayed = now.kind === "task" && now.text === text;
			return now.text === text ? { text: "", lost: false } : {};
		});
		task.onStarted(key, text, stayed);
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
		event.preventDefault();
		// A key that is held down starts nothing.
		if (!event.repeat) void start();
	};
	const notStarted = refused ?? action.error;

	return (
		<form
			aria-label="New task"
			className={styles.form}
			onSubmit={(event) => {
				event.preventDefault();
				void start();
			}}
		>
			{draft.lost === true && (
				<p className={styles.words}>This device does not have the text of that run. Write it again.</p>
			)}
			<TextArea
				aria-label="What the task is"
				onKeyDown={onKeyDown}
				onValueChange={(value) => change({ text: value })}
				placeholder="What should change? One task, in your own words."
				rows={5}
				value={text}
			/>
			{switcher}
			<ModelPicks onPicks={set} picks={picks} setup={setup} />
			{notStarted !== undefined && !missing.includes(notStarted) && (
				<div className={styles.notice} data-refused="" role="alert">
					<span>Not started. {notStarted}</span>
				</div>
			)}
			<div className={styles.send}>
				<p>
					{none ? "It works in a folder of its own on this machine. Nothing is pushed. " : ""}
					{/* The workflow's own rule for a "quick" change (QUICK in flow.js). */}
					You approve the plan first, unless the change is small and clear: at most 3 files and 40 lines.
				</p>
				<Button disabled={!ready || action.pending || text.trim() === ""} type="submit">
					{action.pending ? "Starting…" : "Start task"}
				</Button>
			</div>
		</form>
	);
}
