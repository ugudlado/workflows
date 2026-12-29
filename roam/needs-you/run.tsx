// The open run: the line of its steps, below it what happens now or the step that was pressed, and the decision when it
// asks. Two reads are kept apart: `useRead` gives the question and its answer's id, `useFollow` everything else.

import { announce, Button, Chip, IconButton } from "@earendil-works/elanor-react";
import { ArrowBackIcon, OpenInNewIcon, type PlainAccess, TaskAltIcon } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { useDecision, useRead } from "./ask-view.tsx";
import type { DeskEvent, RunDesk } from "./desk.ts";
import { useFollow } from "./follow.ts";
import { useLate, useNow } from "./late.ts";
import { modelWords } from "./models.ts";
import styles from "./page.module.css";
import { type Sent, waits } from "./queue.ts";
import { RunLine } from "./run-line.tsx";
import { StepView } from "./step-view.tsx";
import { lineOf, nameOf } from "./steps.ts";
import type { RunRow, Runs } from "./vendor/thermoloop/extensions/roam/contract.ts";

export function RunPane(props: {
	readonly runKey: string;
	readonly row: RunRow | undefined;
	/** The answer that was given here, while the list may not say so yet. */
	readonly sent: Sent | undefined;
	readonly runs: PlainAccess<typeof Runs>;
	readonly desk: RunDesk | undefined;
	readonly href: string | undefined;
	readonly narrow: boolean;
	/** An agent of the run asks something that this page cannot answer. */
	readonly agentAsks: boolean;
	/** Opens New thread with this run's text and these models; none: it is not started again from here. */
	readonly onStartAgain: ((models: Readonly<Record<string, string>> | undefined) => void) | undefined;
	readonly onDesk: (event: DeskEvent) => void;
	readonly onSent: (question: number, label: string) => void;
	readonly onBack: () => void;
	readonly onMove: (by: number) => void;
}) {
	const { runKey, row, sent, runs, href, narrow, onDesk, onSent, onBack } = props;
	const root = useRef<HTMLElement>(null);
	const reading = useRef<HTMLElement>(null);
	const liveId = row !== undefined && waits(row) ? row.question : undefined;
	const held = useRead(runs, runKey, liveId, sent?.question);
	// The first of what comes next changes when a step begins to wait for memory, and when it goes on.
	const sign = `${row?.state}/${row?.phase}/${row?.question}/${row?.next?.[0]}`;
	const { followed, failed, gone } = useFollow(runs, runKey, sign);
	// The step that the person pressed; none: what happens now.
	const [pressed, setPressed] = useState<string>();
	// What was said here, shown while the run goes on.
	const [said, setSaid] = useState("");
	const [looked, setLooked] = useState(false);
	const state = followed?.run.state;
	// A run that was just started is not in the list yet: it is read for a while before it counts as gone.
	const overdue = useLate(row === undefined && followed === undefined, 8_000);
	const goes = state === "running" || state === "waiting";
	const now = useNow(goes);
	const marks = followed === undefined ? [] : lineOf(followed, now);
	const current = marks.find((one) => one.state !== "done" && one.state !== "todo");
	const selected = marks.find((one) => one.id === pressed);

	const question = held.read.kind === "ready" ? held.read.run.question : undefined;
	const answered = sent !== undefined && sent.question === liveId && sent.lapsed !== true;
	const reads = held.read.kind === "loading" || held.read.kind === "failed";
	// The question that is held stays; with none held, the one that the list says is being read.
	const asking = question !== undefined || (liveId !== undefined && !answered && reads);
	const asks = selected === undefined && asking;
	const decision = useDecision({
		...props,
		held,
		shown: asks,
		root,
		reading,
		onSent: (id, label) => {
			setSaid(label);
			setLooked(false);
			onSent(id, label);
		},
	});

	const still = sent?.lapsed === true && sent.question === liveId && question === undefined && !looked;
	// A question that came by itself is said aloud; the view and the focus stay.
	const heard = useRef(liveId);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per question
	useEffect(() => {
		if (liveId === undefined || liveId === heard.current) return;
		heard.current = liveId;
		if (liveId === sent?.question) return;
		// What was said was to an earlier question.
		setSaid("");
		if (root.current !== null)
			announce(`${nameOf(row?.workflow ?? "", row?.phase ?? "") || "The run"} waits for you.`, root.current);
	}, [liveId]);

	const press = (id: string) => {
		const next = goes && id === current?.id ? undefined : id;
		// Another step: what was picked is no longer what the person looks at.
		if (next !== pressed) onDesk({ kind: "left" });
		setPressed(next);
	};
	const title = row?.title ?? followed?.run.title ?? "Run";
	return (
		<section aria-label={`Run: ${title}`} className={styles.detail} ref={root}>
			<header className={styles.dhead}>
				{narrow && (
					<IconButton aria-label="Back to the list" hierarchy="tertiary" onClick={onBack}>
						<ArrowBackIcon />
					</IconButton>
				)}
				<div className={styles.grow}>
					<h2>{title}</h2>
					<p className={styles.meta}>
						{decision.label !== undefined && (
							<Chip.Root density="compact" variant="soft">
								<Chip.Label>{decision.label}</Chip.Label>
							</Chip.Root>
						)}
						{row !== undefined && <span>{row.workflow}</span>}
						{row?.held === true && <span>Its chat has the question</span>}
					</p>
					{followed?.models !== undefined && (
						<p className={styles.meta} data-models="">
							Models: {modelWords(followed.models)}
						</p>
					)}
				</div>
				{href !== undefined && (
					<a className={styles.open} href={href}>
						<span className={narrow ? styles.hidden : undefined}>Open in Runs</span>
						<OpenInNewIcon />
					</a>
				)}
			</header>
			{marks.length > 0 && <RunLine marks={marks} onPress={press} shown={selected?.id ?? current?.id} />}
			<section
				aria-label={asks ? "What it asks" : "What happens"}
				className={styles.read}
				data-selectable=""
				ref={reading}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, and keys work from it
				tabIndex={0}
			>
				<div className={styles.col}>
					{props.agentAsks && (
						<div className={styles.notice} role="alert">
							<span>An agent of this run asks you something. Answer it in Pi Roam's Inbox.</span>
						</div>
					)}
					{failed && !(asks && held.read.kind === "failed") && (
						<div className={styles.notice} role="alert">
							<span>Could not read the run just now. Trying again.</span>
						</div>
					)}
					{still && (
						<div className={styles.notice} role="alert">
							<span>This run still asks the question you answered.</span>
							<Button
								hierarchy="secondary"
								onClick={() => {
									setLooked(true);
									setSaid("");
									setPressed(undefined);
									held.load();
									reading.current?.focus();
								}}
							>
								Show it
							</Button>
						</div>
					)}
					{asks ? (
						decision.text
					) : (
						<StepView
							back={
								selected === undefined
									? undefined
									: () => {
											setPressed(undefined);
											reading.current?.focus();
										}
							}
							followed={followed}
							gone={gone || overdue}
							mark={selected ?? (goes ? current : undefined)}
							onStartAgain={
								state === "failed" && props.onStartAgain !== undefined
									? () => props.onStartAgain?.(followed?.models)
									: undefined
							}
							row={row}
						/>
					)}
				</div>
			</section>
			{asks
				? decision.bar
				: said !== "" &&
					goes &&
					selected === undefined && (
						<section aria-label="Answered" className={styles.decide}>
							<p className={styles.answered}>
								<TaskAltIcon />
								<span>
									<b>{said}.</b> The run goes on without you.
								</span>
							</p>
						</section>
					)}
		</section>
	);
}
