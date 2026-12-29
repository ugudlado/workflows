// The live read of the open run: its steps, their times and conversations, its result. The open question is not in it,
// neither as a type nor as a value: what a person decides comes from `useRead` alone (ask-view.tsx), one reply of `show`
// kept as one value. The loop is after Thermoloop's `useShown` (extensions/roam/page/run-view.tsx, MIT, Earendil).

import { isChordError, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type PlainAccess, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { type Low, lowOf } from "./asks.ts";
import { modelsOf } from "./models.ts";
import type { Runs } from "./vendor/thermoloop/extensions/roam/contract.ts";
import type { RunDetail, RunView, StepView } from "./vendor/thermoloop/packages/workflows/verbs.ts";

export type Step = Omit<StepView, "question" | "answer"> & {
	/** A question that is closed, with what was said to it. */
	readonly asked?: { readonly question: string; readonly answer: string | undefined };
};
export type Followed = {
	readonly run: Omit<RunView, "question">;
	readonly steps: readonly Step[];
	/** The model of each step, when the workflow logged them. */
	readonly models?: Readonly<Record<string, string>> | undefined;
	/** Why its step last waited for memory. */
	readonly low?: Low | undefined;
};

/** A run as the line and the steps may see it. The step that asks now carries the question's text too: both go. */
export function followedOf({ run, steps, log = [] }: RunDetail): Followed {
	const { question: _open, ...rest } = run;
	const models = modelsOf(log);
	const low = lowOf(log, run.phase);
	return {
		...(models === undefined ? {} : { models }),
		...(low === undefined ? {} : { low }),
		run: rest,
		steps: steps.map(({ question, answer, label, ...step }) => {
			const open = step.kind === "input" && step.state === "running";
			return {
				...step,
				// Its label is the question's first line.
				label: open ? "" : label,
				...(step.kind === "input" && !open && question !== undefined ? { asked: { question, answer } } : {}),
			};
		}),
	};
}

/** How long one `show` of a run that goes on waits for its end or its question: a new step shows after it at the latest. */
const WAIT_MS = 5_000;
/** How long until a run that waits for an answer is read again, or one whose read failed. */
const POLL_MS = 5_000;
/** A wait that ended sooner was none: the run goes on in the record only, and its machine died. */
const SOON_MS = 500;

export type Shown = {
	/** The last read that came through; a failed one keeps it. */
	readonly followed: Followed | undefined;
	readonly failed: boolean;
	readonly gone: boolean;
};

/** The run `key`, read again while it goes on, and at each change of `sign`: what the live list says of it. */
export function useFollow(runs: PlainAccess<typeof Runs>, key: string, sign: string): Shown {
	const { overlap } = useAction(runs);
	const read = useEffectEvent(overlap);
	const [shown, setShown] = useState<Shown>({ followed: undefined, failed: false, gone: false });

	// biome-ignore lint/correctness/useExhaustiveDependencies: `sign` starts the loop anew
	useEffect(() => {
		const ended = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		// Every call says `wait`, the first one too: a call without it is the read of the question alone.
		const next = async (wait: number): Promise<void> => {
			const since = performance.now();
			const got = await read((ctx) =>
				runs.show({ key, wait }, withAbortSignal(ended.signal, ctx)).catch((error: unknown) => {
					if (isChordError(error) && error.code === "invalid") return undefined;
					throw error;
				}),
			);
			if (ended.signal.aborted) return;
			if (got.kind === "failed") {
				setShown((before) => ({ ...before, failed: true }));
				timer = setTimeout(() => void next(1), POLL_MS);
				return;
			}
			if (got.value === undefined) return setShown({ followed: undefined, failed: false, gone: true });
			const followed = followedOf(got.value);
			setShown({ followed, failed: false, gone: false });
			const waited = wait < WAIT_MS || performance.now() - since > SOON_MS;
			if (followed.run.state === "running" && waited) void next(WAIT_MS);
			else if (followed.run.state === "running" || followed.run.state === "waiting")
				timer = setTimeout(() => void next(1), POLL_MS);
		};
		void next(1);
		return () => {
			ended.abort();
			clearTimeout(timer);
		};
	}, [runs, key, sign]);

	return shown;
}
