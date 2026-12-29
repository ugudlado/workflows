// What a step shows: an agent's conversation, live; a host's commands; a question that was answered, with its answer. A run
// that ended shows its result. The commands follow the look of affectUI's Tool Call Card; no code of it.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Chip, SegmentedControl, SkeletonText } from "@earendil-works/elanor-react";
import { ArrowBackIcon, CheckIcon, CloseIcon, OpenInNewIcon, VisibilityIcon } from "@earendil-works/pi-roam/v1/web";
import { Transcript, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { askOf, type Low, WORDS } from "./asks.ts";
import type { Followed, Step } from "./follow.ts";
import { useNow } from "./late.ts";
import styles from "./page.module.css";
import { type Agent, agentsOf, type Mark, pullOf } from "./steps.ts";
import type { RunRow } from "./vendor/thermoloop/extensions/roam/contract.ts";
import { outcomeOf, whyOf } from "./vendor/thermoloop/packages/workflows/outcome.ts";
import { endOf, spent } from "./words.ts";

/** An agent wrote parts of these: Markdown alone, and pictures stay links. */
const Text = ({ text }: { readonly text: string }) => <Markdown breaks components={imageLinks} text={text} />;

function Result({
	run,
	onStartAgain,
}: {
	readonly run: Followed["run"];
	readonly onStartAgain: (() => void) | undefined;
}) {
	const { report, isRaw, error, status, kind } = outcomeOf(run);
	const pull = pullOf(run.workflow, report);
	const text = isRaw ? `\`\`\`\n${report.join("\n")}\n\`\`\`` : report.join("\n\n");
	const end = endOf(run.state, kind === "short" || status === "stopped" || status === "blocked" ? status : undefined);
	return (
		<div className={styles.sheet} data-result="">
			<p className={styles.note}>
				<Chip.Root density="compact" semantic={end.semantic} variant="soft">
					<Chip.Label>{end.word}</Chip.Label>
				</Chip.Root>
			</p>
			{text === "" && error === undefined ? (
				<p className={styles.note}>It left no report.</p>
			) : (
				<div className={styles.doc}>
					{error !== undefined && <Text text={error} />}
					<Text text={text} />
				</div>
			)}
			{pull !== undefined && (
				<a className={styles.pull} href={pull} rel="noreferrer" target="_blank">
					Open the draft pull request
					<OpenInNewIcon />
				</a>
			)}
			{onStartAgain !== undefined && (
				<div className={styles.note}>
					<Button hierarchy="secondary" onClick={onStartAgain}>
						Start again
					</Button>
				</div>
			)}
		</div>
	);
}

const SAYS = { running: "working", done: "done", failed: "failed" } as const;

const Sign = ({ state }: { readonly state: Step["state"] }) =>
	state === "running" ? <WorkingMark working /> : state === "failed" ? <CloseIcon /> : <CheckIcon />;

/** Which of the agents that work at the same time is read. */
function Agents(props: {
	readonly agents: readonly Agent[];
	readonly shown: string;
	readonly onShow: (role: string) => void;
}) {
	return (
		<SegmentedControl.Root
			aria-label="Agents of this step"
			className={styles.agents}
			// A press on the one that is read takes nothing off.
			onValueChange={([role]) => role !== undefined && props.onShow(role)}
			value={[props.shown]}
		>
			{props.agents.map(({ role, name, last: { state } }) => (
				<SegmentedControl.Item data-agent={role} data-state={state} key={role} value={role}>
					<span className={styles.sign}>
						<Sign state={state} />
					</span>
					{name}
					<span className={styles.hidden}>, {SAYS[state]}</span>
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
	);
}

function Commands({ calls }: { readonly calls: readonly Step[] }) {
	const now = useNow(calls.some((one) => one.state === "running"));
	return (
		<ul aria-label="Commands" className={styles.commands}>
			{calls.map(({ id, label, state, startedAt, endedAt, error }) => (
				<li className={styles.command} data-state={state} key={id}>
					<span className={styles.sign}>
						<Sign state={state} />
					</span>
					<code className={styles.grow}>{label}</code>
					<span className={styles.time}>
						{endedAt !== undefined
							? spent(endedAt - startedAt)
							: state === "running"
								? spent(now - startedAt)
								: ""}
					</span>
					<span className={styles.hidden}>{state}</span>
					{error !== undefined && <p className={styles.why}>{whyOf(error)}</p>}
				</li>
			))}
		</ul>
	);
}

/** The answer first, then what was asked, as the question showed it. */
function Asked({ step: { asked, phase }, workflow }: { readonly step: Step; readonly workflow: string }) {
	if (asked === undefined) return null;
	const ask = askOf({ workflow, phase, question: { text: asked.question } });
	return (
		<div className={styles.sheet} data-asked="">
			<p className={styles.note}>
				<span>
					<b>Answer:</b> {asked.answer ?? "none"}
				</span>
			</p>
			{ask.note !== undefined && (
				<p className={styles.note}>
					<VisibilityIcon />
					<span>{ask.note}</span>
				</p>
			)}
			<div className={styles.doc}>
				<Text text={ask.document} />
			</div>
		</div>
	);
}

/** Why nothing works in this step just now. */
const Pause = ({ low }: { readonly low: Low | undefined }) => (
	<div className={styles.notice} data-pause="">
		<span>
			<b>Waits for free memory.</b>{" "}
			{low !== undefined &&
				`The agents' machine had ${low.free} MB when the wait began, and this step starts with ${low.needs} MB. `}
			It looks again every minute, and asks you after half an hour.
		</span>
	</div>
);

/** A look at the free memory, or the minute after it: neither is work of the step. */
const isLook = ({ kind, label }: Step): boolean => kind === "sleep" || label.includes("MemAvailable");

export function StepView(props: {
	readonly followed: Followed | undefined;
	readonly gone: boolean;
	/** The step that is read; none: the run sets up, or ended. */
	readonly mark: Mark | undefined;
	readonly row: RunRow | undefined;
	/** Set when the person pressed a step: goes back to following. */
	readonly back: (() => void) | undefined;
	readonly onStartAgain: (() => void) | undefined;
}) {
	const { followed, gone, mark, row, back, onStartAgain } = props;
	// The agent that the person pressed, of a step with two; none: the one that still works.
	const [pressed, setPressed] = useState<{ step: string; role: string }>();
	if (gone) return <p className={styles.words}>This run is gone.</p>;
	if (followed === undefined)
		return (
			<output className={styles.words}>
				Reading the run…
				<SkeletonText lines={4} />
			</output>
		);
	const { run } = followed;
	const goes = run.state === "running" || run.state === "waiting";
	const waitsFor = row?.waitsFor ?? run.waitsFor;
	const calls = mark?.calls ?? [];
	const both = mark === undefined ? [] : agentsOf(run.workflow, mark);
	const read =
		both.find(({ role }) => pressed?.step === mark?.id && pressed?.role === role) ??
		both.find(({ last }) => last.state === "running") ??
		both[0];
	const agent = calls.findLast(
		(one) =>
			one.kind === "agent" && one.conversation !== undefined && (read === undefined || one.label === read.role),
	);
	const agents = calls.some((one) => one.kind === "agent");
	const isTask = run.workflow === WORDS.workflow;
	const commands = calls.filter((one) => one.kind !== "input" && one.kind !== "agent" && !(isTask && isLook(one)));
	const pauses = mark?.waitsFor === WORDS.memory;
	const questions = calls.filter((one) => one.asked !== undefined);
	return (
		<div className={styles.view} data-fill={agent !== undefined || undefined} data-view="">
			{back !== undefined && mark !== undefined && (
				<div className={styles.viewhead}>
					<h3>{mark.name}</h3>
					<Button density="compact" hierarchy="secondary" iconStart={<ArrowBackIcon />} onClick={back}>
						{goes ? "Back to now" : "Back to the result"}
					</Button>
				</div>
			)}
			{back === undefined && goes && waitsFor !== undefined && <p className={styles.words}>Waits for {waitsFor}.</p>}
			{mark === undefined ? (
				goes ? (
					<p className={styles.words}>Setting up</p>
				) : (
					<Result onStartAgain={onStartAgain} run={run} />
				)
			) : (
				<>
					{pauses && <Pause low={followed.low} />}
					{questions.map((one) => (
						<Asked key={one.id} step={one} workflow={run.workflow} />
					))}
					{read !== undefined && (
						<Agents agents={both} onShow={(role) => setPressed({ step: mark.id, role })} shown={read.role} />
					)}
					{agent !== undefined && row !== undefined ? (
						<div className={styles.talk}>
							<Transcript
								conversation={agent.conversation as never}
								key={agent.conversation}
								session={row.session}
							/>
						</div>
					) : agents ? (
						<p className={styles.words}>The agent has not started its conversation yet.</p>
					) : commands.length > 0 ? (
						<Commands calls={commands} />
					) : (
						questions.length === 0 && !pauses && <p className={styles.words}>Nothing has run in this step yet.</p>
					)}
				</>
			)}
		</div>
	);
}
