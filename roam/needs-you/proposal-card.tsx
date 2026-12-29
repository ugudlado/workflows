// The card of a schedule that an agent proposed in a chat: exactly what would be kept, and the press that keeps it. It
// stands in the chat's own frame and in the Inbox, so it knows nothing of the page.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	homePath,
	navigate,
	type RequestFormProps,
	useAction,
	usePageSlot,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type Draft, PrefillSlot } from "./drafts.ts";
import { type Picks, requestOf, resolveAll } from "./models.ts";
import styles from "./page.module.css";
import { pageRoute } from "./page-route.ts";
import { NeedsYouApp } from "./plugin.ts";
import { formOf, fullWords } from "./schedule-words.ts";
import type { Deed, Draft as Proposal, Proposed, TaskModels } from "./schedules.ts";
import { browserZone, type HeldSchedules, useSchedules } from "./use-schedules.ts";
import { whenWords } from "./when.ts";
import { useNext } from "./when-field.tsx";

/** What each deed is called: on the press, and once it is done or dropped. */
const DEEDS: Record<Deed, { readonly press: string; readonly done: string; readonly dropped: string }> = {
	create: { press: "Schedule it", done: "Scheduled", dropped: "Not scheduled" },
	change: { press: "Change it", done: "Changed", dropped: "Not changed" },
	pause: { press: "Pause it", done: "Paused", dropped: "Not paused" },
	resume: { press: "Resume it", done: "Resumed", dropped: "Not resumed" },
	run: { press: "Run it now", done: "Started", dropped: "Not started" },
	delete: { press: "Delete it", done: "Deleted", dropped: "Not deleted" },
};

const UNATTENDED = {
	chat: "Nobody watches it: the agent has the project's files and commands, as in a chat you start yourself.",
	task: "The plan waits for your approval, unless the change is small and clear.",
};
/** How a task ends: without a project nothing is pushed. */
const ends = (none: boolean) => (none ? "Nothing is pushed." : "It ends in a draft pull request.");

const STARTS = {
	chat: "A new chat each time",
	task: "A new task each time: plan, build, review",
};

export function ProposalCard(props: RequestFormProps<Proposed, "done">) {
	const { input, status } = props;
	const { do: deed } = input;
	const scheduling = useSchedules();
	const one = input.to ?? input.now;
	if (status !== "open")
		return (
			<p className={styles.words}>
				{status === "resolved"
					? DEEDS[deed].done
					: status === "declined"
						? DEEDS[deed].dropped
						: "Expired: ask again"}
			</p>
		);
	if (one === undefined) return null;
	if (scheduling.held === undefined)
		return <p className={styles.words}>{scheduling.kind === "loading" ? "Loading…" : scheduling.why}</p>;
	return <Open {...props} held={scheduling.held} one={one} scheduling={scheduling} />;
}

function Open(
	props: RequestFormProps<Proposed, "done"> & {
		readonly held: HeldSchedules;
		readonly scheduling: ReturnType<typeof useSchedules>;
		/** The schedule as it would be, or as it is. */
		readonly one: Proposal;
	},
) {
	const { input, held, one, scheduling, canAnswer, pending, decline, request } = props;
	const { do: deed, place, id, now, to } = input;
	const writes = deed === "create" || deed === "change";
	// A new or changed one gets the zone of this press; any other keeps its own.
	const zone = writes ? browserZone() : input.zone;
	const next = useNext(held, deed === "pause" || deed === "delete" || deed === "run" ? undefined : one.when, zone);
	const models = useSessionModels(place as WorkspaceId, "new");
	const action = useAction(held);
	const [, setPrefill] = usePageSlot(PrefillSlot);
	const where = useWorkspace(place as WorkspaceId, ["info"]);
	const info = where.kind === "ready" ? where.held.data.info : undefined;
	// Only Pi itself is in nothing.
	const none = info?.parent === null;
	const project = none ? "No project" : (info?.name ?? "…");

	const kept = scheduling.schedules.find((schedule) => schedule.id === id);
	// As the server does it: only one that stopped by itself goes on with a change.
	const stays = kept !== undefined && !kept.on && kept.stopped === undefined;
	// The models it was made with stay; one that has none gets the standard, as New thread works it out.
	let taskModels: TaskModels | undefined = one.kind === "task" && writes ? kept?.models : undefined;
	let missing: string | undefined;
	if (one.kind === "task" && writes && taskModels === undefined) {
		if (models.kind === "ready") {
			const built = requestOf(resolveAll(models.rows, {}));
			if (built.why === undefined) taskModels = { picks: {}, roles: built.roles, model: built.model } as TaskModels;
			else missing = built.why;
		} else if (models.kind !== "loading") missing = "The models cannot be read now.";
	}
	const waits = one.kind === "task" && writes && taskModels === undefined;

	const confirm = () =>
		action.run((ctx) =>
			held.plain.confirm(
				{ request, zone: browserZone(), ...(taskModels === undefined ? {} : { models: taskModels }) },
				ctx,
			),
		);
	/** Hands the card over to the form, filled in, and drops the card. */
	const edit = async () => {
		await decline();
		const draft: Draft = {
			kind: one.kind,
			text: one.text,
			picks: (kept?.models?.picks ?? {}) as Picks,
			later: true,
			when: formOf(one.when, Date.now()),
			named: { name: one.name, text: one.text },
		};
		const at = deed === "create" ? { place } : { id: id! };
		setPrefill({ ...at, draft });
		const route = deed === "create" ? `project/${place}` : `schedules/${id}/change`;
		navigate(homePath(pageRoute.format(route), NeedsYouApp));
	};
	const nextWords = next?.problem ?? (next?.times[0] === undefined ? "…" : fullWords(next.times[0], zone));

	return (
		<div className={styles.proposal} data-proposal={deed}>
			{deed === "create" && (
				<>
					<blockquote className={styles.quoted}>{one.text}</blockquote>
					<dl className={styles.facts}>
						<dt>Project</dt>
						<dd>{project}</dd>
						<dt>Starts</dt>
						<dd>{STARTS[one.kind]}</dd>
						<dt>When</dt>
						<dd>{whenWords(one.when)}</dd>
						<dt>Next</dt>
						<dd>{nextWords}</dd>
					</dl>
				</>
			)}
			{deed === "change" && now !== undefined && to !== undefined && (
				<>
					<Differences from={now} to={to} />
					<p className={styles.words}>{stays ? "It is off, and stays off." : `Next: ${nextWords}`}</p>
				</>
			)}
			{!writes && (
				<p>
					{deed === "pause" &&
						`Pause “${one.name}” (${whenWords(one.when)})? It starts nothing until it is resumed.`}
					{deed === "resume" && `Resume “${one.name}” (${whenWords(one.when)})? Next: ${nextWords}.`}
					{deed === "run" && `Run “${one.name}” (${whenWords(one.when)}) once now? Its times stay.`}
					{deed === "delete" && `Delete “${one.name}” (${whenWords(one.when)})? Its threads stay.`}
				</p>
			)}
			{deed !== "pause" && deed !== "delete" && (
				<p className={styles.words}>
					{UNATTENDED[one.kind]} {one.kind === "task" && info !== undefined && ends(none)}
				</p>
			)}
			{missing !== undefined && (
				<div className={styles.notice} role="alert">
					<span>{missing}</span>
				</div>
			)}
			{action.error !== undefined && (
				<div className={styles.notice} role="alert">
					<span>Not done. {action.error}</span>
				</div>
			)}
			<div className={styles.presses}>
				<Button disabled={!canAnswer || pending || action.pending || waits} onClick={() => void confirm()}>
					{DEEDS[deed].press}
				</Button>
				{writes && (
					<Button disabled={!canAnswer || pending} hierarchy="secondary" onClick={() => void edit()}>
						{deed === "change" ? "Edit" : "Change"}
					</Button>
				)}
				<Button disabled={!canAnswer || pending} hierarchy="tertiary" onClick={() => void decline()}>
					Not now
				</Button>
			</div>
		</div>
	);
}

/** The old and the new beside each other, only what changes. */
function Differences({ from, to }: { readonly from: Proposal; readonly to: Proposal }) {
	const rows = (
		[
			["Name", from.name, to.name],
			["What", from.text, to.text],
			["Starts", STARTS[from.kind], STARTS[to.kind]],
			["When", whenWords(from.when), whenWords(to.when)],
		] as const
	).filter(([, before, after]) => before !== after);
	return (
		<table className={styles.differences}>
			<thead>
				<tr>
					<td />
					<th>Now</th>
					<th>New</th>
				</tr>
			</thead>
			<tbody>
				{rows.map(([label, before, after]) => (
					<tr key={label}>
						<th scope="row">{label}</th>
						<td>{before}</td>
						<td>{after}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}
