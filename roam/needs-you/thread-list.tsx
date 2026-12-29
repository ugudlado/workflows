// The list of threads under a search field, a filter and New thread. One flat list with the project on each row, or each
// project with its own, which a person may fold.

import { Button, Chip, IconButton, Input, Menu, SkeletonText } from "@earendil-works/elanor-react";
import {
	AddIcon,
	CalendarMonthIcon,
	ChatBubbleIcon,
	CheckIcon,
	CloseIcon,
	DescriptionIcon,
	EditSquareIcon,
	ExpandMoreIcon,
	ForumIcon,
	InfoIcon,
	LayersIcon,
	MoreHorizIcon,
	StopCircleIcon,
} from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReactNode } from "react";
import styles from "./page.module.css";
import type { Line } from "./schedule-words.ts";
import type { Listing, Look, Shape, Thread } from "./threads.ts";
import { ago } from "./words.ts";

const ICONS: Record<Look, ReactNode> = {
	plan: <DescriptionIcon />,
	question: <InfoIcon />,
	held: <ForumIcon />,
	chat: <ChatBubbleIcon />,
	working: <WorkingMark working />,
	paused: <MoreHorizIcon />,
	done: <CheckIcon />,
	failed: <CloseIcon />,
	stopped: <StopCircleIcon />,
};

const TONES = ["information", "positive", "warning", "negative"] as const;

/** A project as a square with its first letter and its name. The colour follows from its id and says nothing more. */
export function Tag(props: { readonly project: { readonly id: string; readonly name: string } | undefined }) {
	const { project } = props;
	// None: "No project".
	const sum = [...(project?.id ?? "")].reduce((total, letter) => total + letter.charCodeAt(0), 0);
	return (
		<span className={styles.tag}>
			<span aria-hidden="true" className={styles.square} data-tone={project && TONES[sum % TONES.length]}>
				{project === undefined ? "–" : project.name.slice(0, 1).toUpperCase()}
			</span>
			<span className={styles.tagname}>{project?.name ?? "No project"}</span>
		</span>
	);
}

export function ThreadRow(props: {
	readonly thread: Thread;
	/** Said where the row does not stand under its project: its project, none for "No project". */
	readonly tag?: { readonly project: { readonly id: string; readonly name: string } | undefined } | undefined;
	readonly open: boolean;
	readonly onPick: (key: string) => void;
}) {
	const { thread, tag, open, onPick } = props;
	const { key, kind, title, says, look, at, unread } = thread;
	const tone = look === "done" ? "positive" : look === "failed" ? "negative" : look === "held" ? "question" : look;
	const what = kind === "task" ? "Task" : "Chat";
	const age = ago(Date.now() - at);
	const line = [thread.scheduled ? "Scheduled" : "", says].filter(Boolean).join(" · ");
	const attributes = {
		"aria-current": open || undefined,
		className: styles.row,
		"data-chat": kind === "chat" ? key.slice("chat/".length) : undefined,
		"data-run": kind === "task" ? key : undefined,
		"data-unread": unread || undefined,
		onClick: () => onPick(key),
		type: "button" as const,
	};
	if (tag !== undefined)
		return (
			<li>
				<button {...attributes}>
					<span className={styles.grow}>
						<span className={`${styles.sub} ${styles.tagline}`}>
							<Tag project={tag.project} />
							<span>{age}</span>
						</span>
						<span className={`${styles.title} ${styles.oneline}`}>{title}</span>
						<span className={styles.kindline} data-kind={tone}>
							<span aria-hidden="true">{ICONS[look]}</span>
							{line === "" ? what : `${what} · ${line}`}
						</span>
					</span>
				</button>
			</li>
		);
	return (
		<li>
			<button {...attributes}>
				<span className={styles.badge} data-kind={tone}>
					{ICONS[look]}
				</span>
				<span className={styles.grow}>
					<span className={styles.hidden}>{what}: </span>
					<span className={styles.title}>{title}</span>
					<span className={styles.sub}>
						<span>{line}</span>
						<span>{age}</span>
					</span>
				</span>
			</button>
		</li>
	);
}

export type ListActions = {
	readonly onPick: (key: string) => void;
	/** Opens New thread in a project. */
	readonly onProject: (place: string) => void;
	readonly onFold: (place: string) => void;
	readonly onAll: (place: string) => void;
	readonly onMore: () => void;
	readonly onSearch: (words: string) => void;
	readonly onFilter: (filter: ReadonlySet<string>) => void;
	readonly onGroup: (group: Shape["group"]) => void;
	readonly onNewThread: () => void;
	readonly onNewProject: () => void;
};

type Named = { readonly id: string; readonly name: string };

/** The projects to filter by, and how the list is grouped. A pick of a project keeps the menu open. */
function FilterMenu(props: {
	readonly projects: readonly Named[];
	readonly pi: string;
	readonly shape: Shape;
	readonly actions: ListActions;
}) {
	const { projects, pi, shape, actions } = props;
	const { filter, group } = shape;
	const toggle = (id: string) => {
		const next = new Set(filter);
		if (!next.delete(id)) next.add(id);
		actions.onFilter(next);
	};
	const mark = (on: boolean) => <span className={styles.check}>{on && <CheckIcon />}</span>;
	return (
		<Menu.Root>
			<Menu.Trigger render={<IconButton aria-label="Filter and group" hierarchy="tertiary" />}>
				<LayersIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-filter-menu="">
						<Menu.Group>
							<Menu.GroupLabel>Projects</Menu.GroupLabel>
							<Menu.Item
								aria-checked={filter.size === 0}
								closeOnClick={false}
								icon={mark(filter.size === 0)}
								onClick={() => actions.onFilter(new Set())}
								role="menuitemcheckbox"
							>
								All projects
							</Menu.Item>
							{[...projects.map((one) => ({ ...one, tag: one })), { id: pi, name: "", tag: undefined }].map(
								({ id, tag }) => (
									<Menu.Item
										aria-checked={filter.has(id)}
										closeOnClick={false}
										icon={mark(filter.has(id))}
										key={id}
										onClick={() => toggle(id)}
										role="menuitemcheckbox"
									>
										<Tag project={tag} />
									</Menu.Item>
								),
							)}
							<Menu.Item icon={<AddIcon />} onClick={actions.onNewProject}>
								New project
							</Menu.Item>
						</Menu.Group>
						<Menu.Separator />
						<Menu.Group>
							<Menu.GroupLabel>Group by</Menu.GroupLabel>
							{(["none", "project"] as const).map((one) => (
								<Menu.Item
									aria-checked={group === one}
									icon={mark(group === one)}
									key={one}
									onClick={() => actions.onGroup(one)}
									role="menuitemradio"
								>
									{one === "none" ? "None, with a project tag" : "Project"}
								</Menu.Item>
							))}
						</Menu.Group>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

function Project(props: {
	readonly listed: Listing["groups"][number];
	readonly folded: boolean;
	readonly all: boolean;
	readonly open: string;
	readonly actions: ListActions;
}) {
	const { listed, folded, all, open, actions } = props;
	const { group, shown, more } = listed;
	const { place, name, threads, need } = group;
	return (
		<section aria-label={name} data-group="project" data-place={place}>
			<div className={styles.project}>
				<IconButton
					aria-expanded={!folded}
					aria-label={`Threads of ${name}`}
					className={styles.fold}
					hierarchy="tertiary"
					onClick={() => actions.onFold(place)}
				>
					<ExpandMoreIcon />
				</IconButton>
				{place === "" ? (
					// Pi's own id is not known yet: there is no page to open.
					<span className={styles.pname}>{name}</span>
				) : (
					<button
						aria-current={open === `project/${place}` || undefined}
						className={styles.pname}
						onClick={() => actions.onProject(place)}
						type="button"
					>
						{name}
					</button>
				)}
				{need > 0 && (
					<span className={styles.count} data-count="">
						{need}
						<span className={styles.hidden}> need you</span>
					</span>
				)}
				{place !== "" && (
					<IconButton
						aria-label={`New thread in ${name}`}
						hierarchy="tertiary"
						onClick={() => actions.onProject(place)}
					>
						<AddIcon />
					</IconButton>
				)}
			</div>
			<ul>
				{shown.map((thread) => (
					<ThreadRow key={thread.key} onPick={actions.onPick} open={thread.key === open} thread={thread} />
				))}
			</ul>
			{!folded && threads.length === 0 && (
				<p className={styles.empty}>{need > 0 ? "Its threads need you, above." : "No threads yet"}</p>
			)}
			{!folded && more > 0 && (
				<Button hierarchy="tertiary" onClick={() => actions.onAll(place)}>
					{all ? "Show fewer" : `Show ${more} more`}
				</Button>
			)}
		</section>
	);
}

export function ThreadList(props: {
	readonly listing: Listing;
	/** The projects, by name. */
	readonly projects: readonly Named[];
	readonly pi: string;
	/** With the filter as it counts. */
	readonly shape: Shape;
	/** How many need the person, whatever the filter. */
	readonly waiting: number;
	readonly loading: boolean;
	/** What cannot be read, in words. */
	readonly notices: readonly string[];
	/** The row on top; none: no schedules here. */
	readonly schedules: { readonly says: Line; readonly open: boolean; readonly onOpen: () => void } | undefined;
	readonly actions: ListActions;
}) {
	const { listing, projects, pi, shape, waiting, loading, notices, schedules, actions } = props;
	const { folded, all, open, search, filter } = shape;
	const { needs, elsewhere, unfound, found, working, recent, more, groups } = listing;
	const rows = (label: string, name: string, threads: readonly Thread[], after?: ReactNode) =>
		threads.length > 0 && (
			<section aria-label={label} data-group={name}>
				<h2 className={styles.group}>{label}</h2>
				<ul>
					{threads.map((thread) => (
						<ThreadRow
							key={thread.key}
							onPick={actions.onPick}
							open={thread.key === open}
							tag={{ project: projects.find((one) => one.id === thread.place) }}
							thread={thread}
						/>
					))}
				</ul>
				{after}
			</section>
		);
	const named = [...filter].map((id) => projects.find((one) => one.id === id)?.name ?? "No project");
	const empty = !loading && needs.length + working.length + recent.length + groups.length === 0 && found === undefined;
	return (
		<section aria-label="Threads" className={styles.list}>
			<header className={styles.listhead}>
				<h1 className={styles.hidden}>Work</h1>
				<output className={styles.hidden}>{waiting} waiting</output>
				<Input
					aria-label="Search threads"
					className={styles.search}
					onKeyDown={(event) => {
						if (event.key !== "Escape") return;
						event.stopPropagation();
						actions.onSearch("");
					}}
					onValueChange={actions.onSearch}
					placeholder="Search threads"
					value={search}
				/>
				<FilterMenu actions={actions} pi={pi} projects={projects} shape={shape} />
				<IconButton aria-label="New thread" hierarchy="tertiary" onClick={actions.onNewThread}>
					<EditSquareIcon />
				</IconButton>
			</header>
			<div className={styles.rows}>
				{schedules && (
					<button
						aria-current={schedules.open || undefined}
						className={`${styles.row} ${styles.schedules}`}
						data-schedules=""
						onClick={schedules.onOpen}
						type="button"
					>
						<CalendarMonthIcon />
						<span className={styles.grow}>Schedules</span>
						<span className={schedules.says.tone === "bad" ? styles.bad : styles.muted}>
							{schedules.says.words}
						</span>
					</button>
				)}
				{filter.size > 0 && (
					<div className={styles.filtered}>
						<Chip.Root
							aria-label={`Filter: ${named.join(", ")}. Show all projects`}
							density="compact"
							onClick={() => actions.onFilter(new Set())}
							render={<button type="button" />}
							variant="soft"
						>
							<Chip.Label>{named.join(", ")}</Chip.Label>
							<CloseIcon />
						</Chip.Root>
					</div>
				)}
				{elsewhere > 0 && (
					<button className={styles.elsewhere} onClick={() => actions.onFilter(new Set())} type="button">
						{elsewhere} more {elsewhere === 1 ? "needs" : "need"} you in other projects
					</button>
				)}
				{unfound > 0 && (
					<button className={styles.elsewhere} onClick={() => actions.onSearch("")} type="button">
						{unfound} more {unfound === 1 ? "needs" : "need"} you, without these words
					</button>
				)}
				{notices.map((notice) => (
					<div className={styles.notice} key={notice} role="alert">
						<span>{notice}</span>
					</div>
				))}
				{loading && (
					<output aria-label="Loading" className={styles.loading}>
						<SkeletonText lines={4} />
					</output>
				)}
				{found === undefined ? (
					<>
						{rows("Needs you", "needs", needs)}
						<div data-group="rest">
							{rows("Working", "working", working)}
							{rows(
								"Recent",
								"recent",
								recent,
								more > 0 && (
									<Button hierarchy="tertiary" onClick={actions.onMore}>
										Show more
									</Button>
								),
							)}
							{groups.map((listed) => (
								<Project
									actions={actions}
									all={all.has(listed.group.place)}
									folded={folded.has(listed.group.place)}
									key={listed.group.place}
									listed={listed}
									open={open}
								/>
							))}
						</div>
					</>
				) : found.length === 0 ? (
					<p className={styles.empty}>No thread has these words in its title.</p>
				) : (
					rows("Results", "found", found)
				)}
				{empty && <p className={styles.empty}>No threads yet</p>}
			</div>
		</section>
	);
}
