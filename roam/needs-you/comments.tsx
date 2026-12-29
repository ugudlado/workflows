// Comments on the plan: select words, write what to change. They wait in a list and go along with "Request changes".

import { Button, IconButton, TextArea } from "@earendil-works/elanor-react";
import { CloseIcon, useKeyMatch } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Comment } from "./choices.ts";
import { COMMANDS } from "./keys.ts";
import styles from "./page.module.css";

const QUOTE_MAX = 2_000;

export function Commented(props: {
	readonly comments: readonly Comment[];
	readonly onAdd: (quote: string, text: string) => void;
	readonly onRemove: (id: number) => void;
	/** The text that can be commented. */
	readonly children: ReactNode;
}) {
	const { comments, onAdd, onRemove, children } = props;
	const text = useRef<HTMLDivElement>(null);
	const [quote, setQuote] = useState("");
	const [words, setWords] = useState<string | null>(null);
	const isEscape = useKeyMatch(COMMANDS.escape);
	// What is selected in the text, kept when the focus moves on to the comment.
	useEffect(() => {
		// Offered once the button is up: a card that shows up mid-drag gets under the pointer and cuts the selection short.
		let down = false;
		const look = () => {
			const selection = document.getSelection();
			if (down || selection === null || selection.isCollapsed) return;
			const { anchorNode, focusNode } = selection;
			if (text.current?.contains(anchorNode) && text.current.contains(focusNode))
				setQuote(selection.toString().trim().slice(0, QUOTE_MAX));
		};
		const press = () => {
			down = true;
		};
		// A touch that starts a selection ends in `pointercancel`; its handles send no pointer events.
		const release = () => {
			down = false;
			look();
		};
		const events = { selectionchange: look, pointerdown: press, pointerup: release, pointercancel: release };
		for (const [name, on] of Object.entries(events)) document.addEventListener(name, on, true);
		return () => {
			for (const [name, on] of Object.entries(events)) document.removeEventListener(name, on, true);
		};
	}, []);
	const done = () => {
		setWords(null);
		setQuote("");
		document.getSelection()?.removeAllRanges();
	};
	return (
		<>
			{comments.length > 0 && (
				<ul aria-label="Your comments" className={styles.comments}>
					{comments.map((one) => (
						<li className={styles.comment} key={one.id}>
							<span className={styles.grow}>
								<q className={styles.quote}>{one.quote}</q>
								{one.text}
							</span>
							<IconButton aria-label="Remove comment" hierarchy="tertiary" onClick={() => onRemove(one.id)}>
								<CloseIcon />
							</IconButton>
						</li>
					))}
				</ul>
			)}
			{quote !== "" && (
				// It floats, so the words under the hand do not move.
				<div className={styles.offer}>
					<div className={styles.card}>
						<q className={styles.quote}>{quote}</q>
						{words !== null && (
							<TextArea
								aria-label="Comment"
								autoFocus
								data-comment=""
								onKeyDown={(event: KeyboardEvent) => {
									if (!isEscape(event.nativeEvent)) return;
									event.preventDefault();
									done();
								}}
								onValueChange={(value: string) => setWords(value)}
								placeholder="What should change here?"
								rows={2}
								value={words}
							/>
						)}
						<div className={styles.go}>
							{words === null ? (
								<Button hierarchy="secondary" onClick={() => setWords("")}>
									Comment
								</Button>
							) : (
								<Button
									disabled={words.trim() === ""}
									hierarchy="secondary"
									onClick={() => {
										onAdd(quote, words.trim());
										done();
									}}
								>
									Add comment
								</Button>
							)}
							<Button hierarchy="tertiary" onClick={done}>
								Cancel
							</Button>
						</div>
					</div>
				</div>
			)}
			<div ref={text}>{children}</div>
		</>
	);
}
