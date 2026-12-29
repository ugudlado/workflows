// The one page: the threads, the open one beside them. On a phone they take turns. A task opens its run, a chat Pi
// Roam's own frame. Thermoloop is only needed for the tasks: without it the chats still work.

import { announce, Button, EmptyState, SkeletonText } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import {
	AddThing,
	type AppProps,
	type PlainAccess,
	useCommand,
	useHeld,
	useLinks,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Asking, useAsking } from "./asking.ts";
import { ChatPane } from "./chat.tsx";
import { useFolded, useMemory, useView } from "./desk.ts";
import { type Changing, type Draft, EMPTY, useStarted } from "./drafts.ts";
import { COMMANDS, useKeys } from "./keys.ts";
import { useLate } from "./late.ts";
import { picksOf } from "./models.ts";
import { ProjectPage } from "./new-thread.tsx";
import styles from "./page.module.css";
import type { PageRoute } from "./page-route.ts";
import { type Places, usePlaces } from "./places.ts";
import { moved, nextNeed, type SentRuns, settled } from "./queue.ts";
import { RunPane } from "./run.tsx";
import { rowWords } from "./schedule-words.ts";
import { SchedulesPage } from "./schedules-page.tsx";
import type { Starter } from "./task-setup.tsx";
import { useRunsList } from "./thermoloop.ts";
import { ThreadList } from "./thread-list.tsx";
import { agentAsks, chatKey, filterOf, listOf, type Shape, type Work, workOf } from "./threads.ts";
import { type Scheduling, useSchedules } from "./use-schedules.ts";
import { type RunRow, Runs } from "./vendor/thermoloop/extensions/roam/contract.ts";

const NONE = [] as const;
const NO_RUNS: readonly RunRow[] = [];
/** How long a chat that was just started may be missing from the list. */
const ARRIVE_MS = 8_000;
/** How long Thermoloop may take to answer before the page says that something is wrong. */
const SLOW_MS = 6_000;

/** The runs, and what stands in the way of them, in words. */
type Tasks = {
	readonly rows: readonly RunRow[];
	/** The list of runs was read, or cannot be. */
	readonly read: boolean;
	readonly trouble: string | undefined;
	/** To read and answer a run; none: it cannot be done now. */
	readonly ready:
		| { readonly runs: PlainAccess<typeof Runs>; readonly workspace: WorkspaceId; readonly thing: ThingId }
		| undefined;
	/** To say what can start in a project. */
	readonly starter: Starter | undefined;
};

function useTasks(): Tasks {
	const { workspace, things, thing, list } = useRunsList();
	const runs = useHeld(Runs, { workspace: PI_WORKSPACE }, NONE);
	const forbidden = runs.kind === "unavailable" || list.kind === "unavailable";
	const missing = useLate(things.kind === "ready" && thing === undefined && !forbidden, 1_000);
	// A contract that does not fit binds to nothing, and says nothing: it only loads for ever.
	const slow = useLate(!forbidden && !missing && (list.kind === "loading" || runs.kind === "loading"), SLOW_MS);
	const failed = [things, list, runs].find((one) => one.kind === "failed");
	const trouble = forbidden
		? "Only the owner of this Pi can see the runs and decide here."
		: missing
			? "Thermoloop is not installed, or it is turned off."
			: failed?.kind === "failed"
				? failed.error
				: slow
					? "Thermoloop's runs cannot be read. Its version may not fit this page, or it does not answer."
					: undefined;
	// A list that fails keeps what was read.
	const last = useRef(NO_RUNS);
	if (list.kind === "ready") last.current = list.held.data.runs;
	return {
		rows: last.current,
		read: list.kind === "ready" || trouble !== undefined,
		trouble,
		ready:
			list.kind === "ready" && runs.kind === "ready" && workspace !== undefined && thing !== undefined
				? { runs: runs.held.plain, workspace, thing }
				: undefined,
		starter: list.kind === "ready" ? list.held.can.write : undefined,
	};
}

export function NeedsYou({ route }: AppProps<PageRoute>) {
	const tasks = useTasks();
	const places = usePlaces();
	const asking = useAsking();
	const scheduling = useSchedules();
	return <Threads asking={asking} places={places} route={route} scheduling={scheduling} tasks={tasks} />;
}

function toggled(set: ReadonlySet<string>, one: string): ReadonlySet<string> {
	const next = new Set(set);
	if (!next.delete(one)) next.add(one);
	return next;
}

/** The project of the thread or page that is open. */
const placeOf = (work: Work, open: string): string | undefined =>
	open.startsWith("project/")
		? open.slice("project/".length)
		: [...work.needs, ...work.groups.flatMap((group) => group.threads)].find(({ key }) => key === open)?.place;

function Threads(props: {
	readonly route: AppProps<PageRoute>["route"];
	readonly tasks: Tasks;
	readonly places: Places;
	readonly asking: Asking;
	readonly scheduling: Scheduling;
}) {
	const { route, tasks, places, asking, scheduling } = props;
	const narrow = useNarrowViewport();
	const links = useLinks();
	const root = useRef<HTMLElement>(null);
	const { desks, onDesk, answered, setAnswered } = useMemory();
	const [folded, fold] = useFolded();
	const [all, setAll] = useState<ReadonlySet<string>>(() => new Set());
	const [adding, setAdding] = useState(false);
	// What was written in New thread, and the keys of the starts that did not work yet: kept while the page is open.
	const draft = useRef<Draft>(EMPTY);
	const keys = useRef(new Map<string, string>());
	const changing = useRef(new Map<string, Changing>());
	const { remember, textOf } = useStarted();
	const picked = route.value;
	const { rows } = tasks;
	const { pi, projects, chats } = places;
	const { asks } = asking;
	const { starts, schedules } = scheduling;
	const work = workOf({ pi: pi ?? "", projects, chats, runs: rows, asks, sent: answered, starts, schedules });
	const { group, filter, setGroup, setFilter } = useView();
	// Not kept.
	const [search, setSearch] = useState("");
	const [pages, setPages] = useState(0);
	const known = new Set([pi ?? "", ...projects.map(({ id }) => id)]);
	const shape: Shape = {
		group,
		filter: filterOf(filter, known),
		search,
		folded,
		all,
		pages,
		open: picked,
	};
	const listing = listOf(work, known, shape);
	const { order } = listing;
	const sorted = projects.toSorted((a, b) => a.name.localeCompare(b.name));
	useSettled(rows, answered, setAnswered, tasks.ready !== undefined);
	// For an answer that arrives after the reader went on.
	const now = useRef({ picked, work });
	useLayoutEffect(() => {
		now.current = { picked, work };
	});
	const pick = (key: string, step = false) => {
		if (key === picked) return;
		// Only a run has a desk; its key holds no slash.
		if (picked !== "" && !picked.includes("/")) onDesk(picked, { kind: "left" });
		if (step) route.go(key);
		else route.replace(key);
	};
	const open = (key: string) => pick(key, narrow);
	const move = (by: number) => pick(moved(order, picked, by) ?? picked);
	// A wide page opens on the first task that needs you, never on a chat: that would mark it read. Only as it opens:
	// later the open thread changes at the reader's word, or with an answer.
	const first = useRef(!narrow && picked === "");
	const settledFirst = tasks.read && places.read && (asking.read || asking.missing);
	useEffect(() => {
		if (!first.current) return;
		if (picked !== "") first.current = false;
		if (!first.current || !settledFirst) return;
		first.current = false;
		const task = now.current.work.needs.find((one) => one.kind === "task");
		if (task !== undefined) route.replace(task.key);
	}, [route, picked, settledFirst]);
	const sent = (key: string, question: number, label: string) => {
		setAnswered((before) => ({ ...before, [key]: { question, label, at: Date.now() } }));
		if (now.current.picked !== key) return;
		const tasksThatNeed = now.current.work.needs.filter((one) => one.kind === "task");
		const next = nextNeed(tasksThatNeed, key);
		const to = tasksThatNeed.find((one) => one.key === next);
		if (root.current !== null)
			announce(to === undefined ? "No other task needs you." : `Next: ${to.title}.`, root.current);
		// With none, the page stays on the run and follows it.
		if (next !== undefined) route.replace(next);
	};
	/** New thread as a schedule, in the place of the thread that was open. */
	const newSchedule = () => {
		draft.current = { ...draft.current, later: true };
		newThread();
	};
	const startAgain = (key: string, place: string, models: Readonly<Record<string, string>> | undefined) => {
		const text = textOf(key);
		draft.current = { kind: "task", text: text ?? "", picks: picksOf(models), lost: text === undefined };
		open(`project/${place}`);
	};
	const newThread = () => {
		const only = shape.filter.size === 1 ? [...shape.filter][0] : undefined;
		const place = placeOf(work, picked) ?? only ?? sorted[0]?.id ?? pi;
		if (place !== undefined) open(`project/${place}`);
	};
	useCommand(COMMANDS.newThread, newThread);
	const blank = picked === "";
	const scheduled = picked.startsWith("schedules/") ? picked : undefined;
	const chat = picked.startsWith("chat/") ? chats.find((one) => chatKey(one.session) === picked) : undefined;
	const project = picked.startsWith("project/") ? picked.slice("project/".length) : undefined;
	// Only a run's key has no slash.
	const run = blank || picked.includes("/") ? undefined : picked;
	const row = rows.find((one) => one.key === run);
	const loading = !tasks.read || !places.read;
	const overdue = useLate(!loading && picked.startsWith("chat/") && chat === undefined, ARRIVE_MS);
	const notices = [
		tasks.trouble,
		places.failed ? "Some projects or chats cannot be read now." : undefined,
		asking.missing ? "Pi Roam's Inbox cannot be read now: chats that ask you may be missing." : undefined,
	].filter((one) => one !== undefined);
	const nothing =
		!loading && projects.length === 0 && work.needs.length === 0 && work.groups.length === 0 && !schedules.length;
	const name =
		project === undefined
			? undefined
			: project === pi
				? "No project"
				: projects.find((one) => one.id === project)?.name;
	const gone = (words: string, waits = loading) => (
		<section aria-label="Thread" className={styles.detail}>
			<div className={styles.blank}>
				{waits ? (
					<output aria-label="Loading" className={styles.loading}>
						<SkeletonText lines={4} />
					</output>
				) : (
					<p>{words}</p>
				)}
				{narrow && (
					<Button hierarchy="secondary" onClick={() => pick("")}>
						Back to the list
					</Button>
				)}
			</div>
		</section>
	);
	return (
		<main className={styles.page} data-narrow={narrow || undefined} data-reading={!blank || undefined} ref={root}>
			{nothing && blank ? (
				<div className={styles.blank}>
					{notices.map((notice) => (
						<div className={styles.notice} key={notice} role="alert">
							<span>{notice}</span>
						</div>
					))}
					<EmptyState.Root>
						<EmptyState.Body>
							<EmptyState.Copy>
								<EmptyState.Title level={1}>No project yet</EmptyState.Title>
								<EmptyState.Description>
									A project holds your chats and tasks on one folder.
								</EmptyState.Description>
							</EmptyState.Copy>
						</EmptyState.Body>
					</EmptyState.Root>
					<div className={styles.actions}>
						<Button onClick={() => setAdding(true)}>New project</Button>
						<Button hierarchy="secondary" onClick={newThread}>
							Start without a project
						</Button>
					</div>
				</div>
			) : (
				<div className={styles.panes}>
					{(!narrow || blank) && (
						<ThreadList
							actions={{
								onPick: open,
								onProject: (place) => open(`project/${place}`),
								onFold: fold,
								onAll: (place) => setAll((before) => toggled(before, place)),
								onMore: () => setPages((before) => before + 1),
								onSearch: setSearch,
								onFilter: setFilter,
								onGroup: setGroup,
								onNewThread: newThread,
								onNewProject: () => setAdding(true),
							}}
							listing={listing}
							loading={loading}
							notices={notices}
							pi={pi ?? ""}
							schedules={
								scheduling.held && {
									says: rowWords(schedules, Date.now()),
									open: scheduled !== undefined,
									onOpen: () => open("schedules/all"),
								}
							}
							projects={sorted}
							shape={shape}
							waiting={work.needs.length}
						/>
					)}
					{run !== undefined &&
						(tasks.ready === undefined ? (
							gone(tasks.trouble ?? "", tasks.trouble === undefined)
						) : (
							<RunPane
								agentAsks={row !== undefined && agentAsks(row, asks)}
								desk={desks[run]}
								href={links.href(
									{ kind: "thing", workspace: tasks.ready.workspace, thing: tasks.ready.thing },
									{ kind: "app", app: CodingApp, piece: [run] },
								)}
								key={run}
								narrow={narrow}
								onBack={() => pick("")}
								onDesk={(event) => onDesk(run, event)}
								onMove={move}
								onStartAgain={
									row?.workflow === "task" &&
									(row.place === pi || projects.some((one) => one.id === row.place))
										? (models) => startAgain(run, row.place!, models)
										: undefined
								}
								onSent={(question, label) => sent(run, question, label)}
								row={row}
								runKey={run}
								runs={tasks.ready.runs}
								sent={answered[run]}
							/>
						))}
					{picked.startsWith("chat/") &&
						(chat === undefined ? (
							gone("This chat is gone, or cannot be read.", !overdue)
						) : (
							<ChatPane
								key={chat.session}
								narrow={narrow}
								onBack={() => pick("")}
								session={chat.session}
								title={chat.title}
							/>
						))}
					{scheduled !== undefined && (
						<SchedulesPage
							at={scheduled}
							changing={changing.current}
							narrow={narrow}
							onBack={() => pick("")}
							onNew={newSchedule}
							onPick={open}
							pi={pi}
							projects={sorted}
							scheduling={scheduling}
							task={{ trouble: tasks.trouble, starter: tasks.starter }}
						/>
					)}
					{project !== undefined &&
						(name === undefined ? (
							gone("This project is gone.")
						) : (
							<ProjectPage
								draft={draft}
								narrow={narrow}
								onBack={() => pick("")}
								onChat={(session) => {
									if (now.current.picked === picked) open(`chat/${session}`);
								}}
								onNewProject={() => setAdding(true)}
								onPick={open}
								onProject={(id) => pick(`project/${id}`)}
								pi={pi}
								onScheduled={(id) => {
									if (now.current.picked === picked) open(`schedules/${id}`);
								}}
								project={project}
								projects={sorted}
								schedules={scheduling}
								task={{
									trouble: tasks.trouble,
									starter: tasks.starter,
									keys: keys.current,
									onStarted: (key, text, stayed) => {
										remember(key, text);
										if (stayed && now.current.picked === picked) open(key);
									},
								}}
								threads={[
									...work.needs.filter((thread) => thread.place === project),
									...(work.groups.find((group) => group.place === project)?.threads ?? []),
								]}
							/>
						))}
					{blank && !narrow && (
						<section aria-label="No thread picked" className={styles.detail}>
							<div className={styles.blank}>
								<p>Pick a thread to read it.</p>
							</div>
						</section>
					)}
				</div>
			)}
			{(run === undefined || tasks.ready === undefined) && (
				<ListKeys narrow={narrow && !blank} onBack={() => pick("")} onMove={move} />
			)}
			{adding && pi !== undefined && (
				<AddThing
					onAdded={(added) => {
						setAdding(false);
						if (added.kind === "workspace") open(`project/${added.workspace}`);
					}}
					onClose={() => setAdding(false)}
					start={{ kind: Project.name }}
					workspace={pi as WorkspaceId}
				/>
			)}
		</main>
	);
}

/** How long the list may say that a run still waits with the question that was answered. */
const LAPSE_MS = 10_000;

/** Forgets an answer once the list says something else, and says when it has not for too long. */
function useSettled(
	rows: readonly RunRow[],
	answered: SentRuns,
	setAnswered: (update: (before: SentRuns) => SentRuns) => void,
	read: boolean,
) {
	useEffect(() => {
		// A list that was not read says nothing about what was answered.
		const done = read ? settled(answered, rows) : [];
		if (done.length > 0)
			setAnswered((before) => Object.fromEntries(Object.entries(before).filter(([key]) => !done.includes(key))));
		const timers = Object.entries(answered)
			.filter(([, one]) => one.lapsed !== true)
			.map(([key, one]) =>
				setTimeout(
					() =>
						setAnswered((before) =>
							before[key] === one ? { ...before, [key]: { ...one, lapsed: true } } : before,
						),
					Math.max(0, one.at + LAPSE_MS - Date.now()),
				),
			);
		return () => timers.forEach(clearTimeout);
	}, [rows, answered, setAnswered, read]);
}

/** With no run open the keys only move, and on a phone go back. */
function ListKeys(props: {
	readonly narrow: boolean;
	readonly onBack: () => void;
	readonly onMove: (by: number) => void;
}) {
	const { narrow, onBack, onMove } = props;
	useKeys({
		down: () => onMove(1),
		up: () => onMove(-1),
		back: narrow ? onBack : undefined,
		enter: undefined,
		reason: undefined,
		pick: undefined,
	});
	return null;
}
