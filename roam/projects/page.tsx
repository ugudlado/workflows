// The board: one row a project, grouped by what it needs from you.

import { Button, EmptyState, SkeletonText } from "@earendil-works/elanor-react";
import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { useCallback, useEffect, useState } from "react";
import type { Board, Group, Row } from "./board.ts";
import { FixPanel } from "./fix.tsx";
import styles from "./page.module.css";
import { BOARD_PATH } from "./plugin.ts";

type State =
	| { readonly kind: "loading" }
	| { readonly kind: "setup" }
	| { readonly kind: "failed"; readonly why: string }
	| { readonly kind: "ready"; readonly board: Board };

const GROUPS: readonly Group[] = ["Failing", "Waiting on you", "Moving"];
const EVERY_MS = 5 * 60_000;

async function load(fresh: boolean): Promise<State> {
	const token = localStorage.getItem(SIGN_IN_STORAGE);
	const answer = await fetch(fresh ? `${BOARD_PATH}?fresh=1` : BOARD_PATH, {
		headers: token ? { Authorization: `Bearer ${token}` } : {},
	});
	if (!answer.ok) return { kind: "failed", why: `The server answered ${answer.status}.` };
	const value = (await answer.json()) as Board | { setup: true };
	return "setup" in value ? { kind: "setup" } : { kind: "ready", board: value };
}

function Nothing({ title, why }: { readonly title: string; readonly why: string }) {
	return (
		<EmptyState.Root>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={1}>{title}</EmptyState.Title>
					<EmptyState.Description>{why}</EmptyState.Description>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

function ProjectRow({ row, onFix }: { readonly row: Row; readonly onFix: (row: Row) => void }) {
	return (
		<li className={styles.row}>
			<span className={styles.dot} data-health={row.health} role="img" aria-label={`health: ${row.health}`} />
			<div className={styles.words}>
				<strong>{row.name}</strong>
				<span title={row.stands}>{row.stands}</span>
			</div>
			{row.waiting ? <em className={styles.waiting}>{row.waiting}</em> : <span className={styles.none} />}
			{row.group === "Failing" ? (
				<button className={styles.action} type="button" onClick={() => onFix(row)}>
					Fix CI
				</button>
			) : (
				<a className={styles.action} href={row.action.url} target="_blank" rel="noreferrer">
					{row.action.label}
				</a>
			)}
		</li>
	);
}

export function ProjectsPage() {
	const [state, setState] = useState<State>({ kind: "loading" });
	const [busy, setBusy] = useState(false);
	const [lost, setLost] = useState<string>();
	const [fixing, setFixing] = useState<Row>();
	const read = useCallback(async (fresh: boolean) => {
		setBusy(true);
		const next = await load(fresh).catch((): State => ({ kind: "failed", why: "The server cannot be reached." }));
		setLost(next.kind === "failed" ? next.why : undefined);
		// A poll that fails leaves the board that is there.
		setState((before) => (next.kind === "failed" && before.kind === "ready" ? before : next));
		setBusy(false);
	}, []);
	useEffect(() => {
		void read(false);
		const timer = setInterval(() => void read(false), EVERY_MS);
		return () => clearInterval(timer);
	}, [read]);

	if (state.kind === "loading") return <SkeletonText />;
	if (state.kind === "setup")
		return (
			<Nothing
				title="No GitHub token yet"
				why="Put a read-only token in ~/.config/projects-board/token on the Pi's machine, one a line."
			/>
		);
	if (state.kind === "failed")
		return (
			<>
				<Nothing title="The board could not be read" why={state.why} />
				<Button disabled={busy} onClick={() => void read(false)}>
					Retry
				</Button>
			</>
		);
	if (fixing !== undefined) return <FixPanel row={fixing} onBack={() => setFixing(undefined)} />;
	const { rows, readAt, troubles } = state.board;
	const waiting = rows.filter((row) => row.group === "Waiting on you").length;
	return (
		<div className={styles.page}>
			<header className={styles.header}>
				<h1>Projects</h1>
				<span>
					{rows.length} projects · {waiting} waiting on you · read at {new Date(readAt).toLocaleTimeString()}
				</span>
				<Button hierarchy="tertiary" disabled={busy} onClick={() => void read(true)}>
					Refresh
				</Button>
			</header>
			{[...(lost ? [lost] : []), ...troubles].map((trouble) => (
				<p key={trouble} role="alert">
					{trouble}
				</p>
			))}
			{GROUPS.map((group) => {
				const these = rows.filter((row) => row.group === group);
				if (these.length === 0) return null;
				return (
					<section key={group} aria-label={group}>
						<h2>
							{group} <small>{these.length}</small>
						</h2>
						<ul>
							{these.map((row) => (
								<ProjectRow key={row.fullName} row={row} onFix={setFixing} />
							))}
						</ul>
					</section>
				);
			})}
		</div>
	);
}
