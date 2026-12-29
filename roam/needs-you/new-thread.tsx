// New thread: a task or a chat, in a project or without one, and below it all threads there.

import { Button, IconButton, Menu, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, ExpandMoreIcon, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { Draft } from "./drafts.ts";
import { useLate } from "./late.ts";
import { GROUPS, keyOf, type Picks, requestOf, resolveAll } from "./models.ts";
import styles from "./page.module.css";
import type { useRunsList } from "./thermoloop.ts";
import { ThreadRow } from "./thread-list.tsx";
import type { Thread } from "./threads.ts";
import { CARD_CHARS, Runs } from "./vendor/thermoloop/extensions/roam/contract.ts";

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
	readonly task: TaskPlace;
	readonly onProject: (project: string) => void;
	readonly onNewProject: () => void;
	readonly onChat: (session: SessionId) => void;
	readonly onBack: () => void;
	readonly onPick: (key: string) => void;
}) {
	const { project, pi, projects, threads, narrow, task, onProject, onChat, onBack, onPick } = props;
	const [draft, setDraft] = useState(props.draft.current);
	// Over what is written now, not over what was when a slow answer was asked for.
	const change: Change = (more) => {
		const now = props.draft.current;
		const next = { ...now, ...(typeof more === "function" ? more(now) : more) };
		props.draft.current = next;
		setDraft(next);
	};
	const { kind } = draft;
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
					<SegmentedControl.Root
						aria-label="Kind of thread"
						className={styles.kinds}
						onValueChange={([next]) => next !== undefined && change({ kind: next as Draft["kind"] })}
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
					{kind === "task" && (
						// Anew for each project: a start goes to the one in the heading, or nowhere.
						<TaskForm change={change} draft={draft} key={project} none={none} project={project} task={task} />
					)}
					{chatted && (
						<div className={styles.chatstart} hidden={kind !== "chat"}>
							<StartComposer onStarted={onChat} place={project as WorkspaceId} />
						</div>
					)}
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

function TaskForm(props: {
	readonly project: string;
	/** Without a project: Pi's own start folder, and nothing is pushed. */
	readonly none: boolean;
	readonly draft: Draft;
	readonly task: TaskPlace;
	readonly change: Change;
}) {
	const { project, none, draft, task, change } = props;
	const { text, picks } = draft;
	const runs = useHeld(Runs, { workspace: project as WorkspaceId }, NONE);
	const offered = useOffered(task.starter, project);
	const nearest = useNearestDefaults(project as WorkspaceId);
	const models = useSessionModels(project as WorkspaceId, "new");
	const action = useAction(runs.kind === "ready" ? runs.held : undefined);
	const [changing, setChanging] = useState(false);
	const [refused, setRefused] = useState<string>();
	// Also against a second press in the same turn, before the button is drawn anew.
	const sending = useRef(false);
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
	if (why !== undefined)
		return (
			<div className={styles.notice} role="alert">
				<span>{why}</span>
			</div>
		);

	const rows = models.kind === "ready" ? models.rows : undefined;
	const all = rows === undefined ? undefined : resolveAll(rows, picks);
	const missing = all === undefined ? [] : GROUPS.flatMap(({ group }) => all[group].why ?? []);
	const open = changing || Object.keys(picks).length > 0 || missing.length > 0;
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
	const set = (next: Picks) => {
		setRefused(undefined);
		change({ picks: next });
	};

	const start = async () => {
		if (!ready || sending.current || text.trim() === "") return;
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
	const same = all !== undefined && all.build.name !== undefined && all.build.name === all.review.name;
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
									set({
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
							set({});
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
