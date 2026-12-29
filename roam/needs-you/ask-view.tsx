// The decision: the question that was read, and the answer to it. What is shown, its choices and the id that an answer goes
// to come from one reply of `show`, kept as one value: approving a plan that nobody read is what this page must never do.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { announce, Button, SkeletonText } from "@earendil-works/elanor-react";
import { type PlainAccess, useAction, VisibilityIcon } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { askOf } from "./asks.ts";
import { type ArmedEvent, confirming, pickedOf } from "./choices.ts";
import { Commented } from "./comments.tsx";
import { DecisionBar } from "./decision-bar.tsx";
import { askKey, CLEAR, type DeskEvent, deskAt, type RunDesk } from "./desk.ts";
import { useKeys } from "./keys.ts";
import { useLate } from "./late.ts";
import styles from "./page.module.css";
import { waits } from "./queue.ts";
import type { RunRow, Runs } from "./vendor/thermoloop/extensions/roam/contract.ts";
import type { RunView } from "./vendor/thermoloop/packages/workflows/verbs.ts";

export type Read =
	| { readonly kind: "loading" }
	| { readonly kind: "failed" }
	/** The question that was held was answered here: none is held. */
	| { readonly kind: "none" }
	| { readonly kind: "ready"; readonly run: RunView };

/**
 * Reads the run once when it is picked, and again only at the reader's word: nothing swaps under their hand. By itself it
 * reads only while it holds no question, once for each question id that the live list says.
 */
export function useRead(
	runs: PlainAccess<typeof Runs>,
	key: string,
	liveId: number | undefined,
	sentId: number | undefined,
) {
	const [read, setRead] = useState<Read>({ kind: "loading" });
	const latest = useRef(0);
	// The question id that the last read by itself was for; the read on picking the run is one.
	const asked = useRef(liveId);
	const { overlap } = useAction(runs);
	const load = useCallback(() => {
		const mine = ++latest.current;
		setRead({ kind: "loading" });
		void overlap((ctx) => runs.show({ key }, ctx)).then((got) => {
			// A later read has overtaken this one.
			if (mine !== latest.current) return;
			setRead(got.kind === "done" ? { kind: "ready", run: got.value.run } : { kind: "failed" });
		});
	}, [runs, key, overlap]);
	const release = useCallback(() => {
		latest.current++;
		setRead({ kind: "none" });
	}, []);
	const first = useRef(load);
	useEffect(() => first.current(), []);
	const heldId = read.kind === "ready" ? read.run.question?.id : undefined;
	useEffect(() => {
		if (liveId === undefined || read.kind === "loading") return;
		if (heldId !== undefined) return;
		if (liveId === sentId) return;
		if (liveId === asked.current) return;
		asked.current = liveId;
		load();
	}, [liveId, sentId, heldId, read, load]);
	return { read, load, release };
}

const ENDED: Partial<Record<RunRow["state"], string>> = {
	stopped: "This run was stopped.",
	completed: "This run has ended.",
	failed: "This run has ended.",
};

/** The parts of the question that is shown, and its keys. With `shown` off, only the keys that move are there. */
export function useDecision(props: {
	readonly runKey: string;
	/** The live row: it says that the run waits and with which question id, never what is asked. */
	readonly row: RunRow | undefined;
	readonly held: ReturnType<typeof useRead>;
	readonly shown: boolean;
	readonly runs: PlainAccess<typeof Runs>;
	readonly desk: RunDesk | undefined;
	readonly narrow: boolean;
	readonly root: RefObject<HTMLElement | null>;
	readonly reading: RefObject<HTMLElement | null>;
	readonly onDesk: (event: DeskEvent) => void;
	readonly onSent: (question: number, label: string) => void;
	readonly onBack: () => void;
	readonly onMove: (by: number) => void;
}): {
	/** What it asks, in a few words. */
	readonly label: string | undefined;
	readonly text: ReactNode;
	readonly bar: ReactNode;
} {
	const { runKey, row, held, shown, runs, desk = CLEAR, narrow, root, reading, onDesk, onSent } = props;
	const { onBack, onMove } = props;
	const { read, load, release } = held;
	const { overlap } = useAction(runs);
	const run = read.kind === "ready" ? read.run : undefined;
	const question = run?.question;
	const ask =
		run === undefined || question === undefined
			? undefined
			: askOf({ workflow: run.workflow, phase: run.phase, question });
	const liveId = row !== undefined && waits(row) ? row.question : undefined;
	// Worked out at each render from the two ids, so a list that lags behind a fresh read clears by itself.
	const differs = question !== undefined && question.id !== liveId;
	const locked = differs || desk.sending !== "";
	const key = question === undefined ? "" : askKey(runKey, question.id);
	const mine = deskAt(desk, key);
	/** Nothing was picked or written at this question: what "Send answer" would send is from an earlier one. */
	const old = mine.armed.pick === "" && mine.ask !== key;
	const said = useLate(differs && desk.sending === "", 1_000);
	// The pick is dropped, not only hidden: it does not come back with the lock gone.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per change of the lock
	useEffect(() => {
		if (differs) onDesk({ kind: "left" });
	}, [differs]);

	const arm = (event: ArmedEvent) => onDesk({ kind: "armed", ask: key, event });
	const focus = (part: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(part)?.focus());
	const pick = (id: string, by: "key" | "pointer") => {
		const choice = ask?.choices.find((one) => one.id === id);
		if (choice === undefined || locked) return;
		arm({ kind: "pick", choice, by, at: performance.now() });
		if (choice.needsReason) focus("[data-reason]");
		else if (by === "pointer") focus("[data-confirm]");
	};
	const confirm = async (by: "key" | "pointer") => {
		if (ask === undefined || question === undefined || locked) return;
		// A draft written at an earlier question makes "Send answer" ready here: only a press on the button may send it.
		if (by === "key" && old) return void focus("[data-reason]");
		const got = confirming(ask, mine.armed, { at: performance.now() }, mine.comments);
		if (got === null) return;
		if (got === "words") return void focus("[data-reason]");
		onDesk({ kind: "sending", label: got.choice.label });
		const done = await overlap((ctx) => runs.answer({ key: runKey, question: question.id, text: got.text }, ctx));
		if (done.kind === "done") {
			onDesk({ kind: "sent" });
			if (root.current !== null) announce(`${got.choice.done}.`, root.current);
			reading.current?.focus();
			onSent(question.id, got.choice.done);
			return release();
		}
		// Why it failed is in the run itself: is the question that was answered still the open one?
		const now = await overlap((ctx) => runs.show({ key: runKey }, ctx));
		const closed = now.kind === "done" && now.value.run.question?.id !== question.id;
		onDesk({ kind: "refused", error: closed ? "This was already answered." : "Not sent. Try again." });
	};
	const cancel = () => {
		arm({ kind: "cancel" });
		reading.current?.focus();
	};
	const reread = () => {
		onDesk({ kind: "reread" });
		load();
		reading.current?.focus();
	};
	const decides = shown && ask !== undefined && !locked;
	useKeys({
		down: () => onMove(1),
		up: () => onMove(-1),
		back: decides && mine.armed.pick !== "" ? cancel : narrow ? onBack : undefined,
		enter: decides && pickedOf(ask, mine.armed) !== undefined ? () => void confirm("key") : undefined,
		reason: decides
			? () => {
					const writes = pickedOf(ask, mine.armed)?.needsReason === true;
					if (ask.free || writes) return void focus("[data-reason]");
					const first = ask.choices.find((one) => one.needsReason);
					if (first !== undefined) pick(first.id, "key");
				}
			: undefined,
		pick: decides
			? (n) => {
					const choice = ask.choices[n - 1];
					if (choice !== undefined && ask.choices.length > 1) pick(choice.id, "key");
				}
			: undefined,
	});
	if (!shown) return { label: ask?.label, text: null, bar: null };

	// An agent wrote it: Markdown alone, and pictures stay links, so nothing loads by itself.
	const doc = (
		<div className={styles.doc} data-document="">
			<Markdown breaks components={imageLinks} text={ask?.document ?? ""} />
		</div>
	);
	const text = (
		<>
			{said && (
				<div className={styles.notice} role="alert">
					<span>
						{liveId !== undefined
							? "This run asks something new."
							: row === undefined
								? "This run is gone."
								: (ENDED[row.state] ?? "This was answered elsewhere.")}
					</span>
					<Button hierarchy="secondary" onClick={reread}>
						{liveId !== undefined ? "Show it" : "Show the run"}
					</Button>
				</div>
			)}
			{read.kind === "loading" && (
				<output aria-label="Loading the question">
					<SkeletonText lines={4} />
				</output>
			)}
			{read.kind === "failed" && (
				<div className={styles.notice} role="alert">
					<span>Could not read this run. Its machine may be away.</span>
					<Button hierarchy="secondary" onClick={load}>
						Try again
					</Button>
				</div>
			)}
			{ask !== undefined && (
				<div className={styles.sheet}>
					{ask.note !== undefined && (
						<p className={styles.note}>
							<VisibilityIcon />
							<span>{ask.note}</span>
						</p>
					)}
					{ask.choices.some((one) => one.quotes) && !locked ? (
						<Commented
							comments={desk.comments}
							onAdd={(quote, words) => onDesk({ kind: "comment", quote, text: words })}
							onRemove={(id) => onDesk({ kind: "uncomment", id })}
						>
							{doc}
						</Commented>
					) : (
						doc
					)}
				</div>
			)}
		</>
	);
	const bar = ask !== undefined && (
		<>
			{desk.error !== "" && (
				<p className={styles.error} role="alert">
					{desk.error}
				</p>
			)}
			<DecisionBar
				ask={ask}
				desk={mine}
				locked={locked}
				narrow={narrow}
				old={old}
				onCancel={cancel}
				onConfirm={(by) => void confirm(by)}
				onNote={(note) => arm({ kind: "note", note })}
				onPick={pick}
				onTo={(to) => arm({ kind: "to", to })}
			/>
		</>
	);
	return { label: ask?.label, text, bar };
}
