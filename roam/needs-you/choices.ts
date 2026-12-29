// What a person may decide about a question now, and how a pick becomes the text that is sent. A pick sends nothing;
// `confirming` answers what the confirm sends.

export type Comment = { readonly id: number; readonly quote: string; readonly text: string };
export type Words = { readonly note: string; readonly to: string; readonly comments: readonly Comment[] };

export type Choice = {
	readonly id: string;
	readonly label: string;
	/** Under the label: what it is, in a few words. */
	readonly says: string;
	/** What the confirm will do, said before it does. */
	readonly effect: string;
	/** What the row says once it was sent. */
	readonly done: string;
	/** Needs words, or comments on the plan. */
	readonly needsReason: boolean;
	/** The comments on the plan go along. */
	readonly quotes: boolean;
	/** The steps the run may go to. */
	readonly back: readonly string[];
	readonly danger: boolean;
	readonly send: (words: Words) => string;
};

export type Ask = {
	/** What is asked, as a heading says it. */
	readonly label: string;
	/** A short text above what there is to read. */
	readonly note?: string;
	/** What there is to read, as Markdown. */
	readonly document: string;
	/** A question in open words: what the person writes is the answer. */
	readonly free: boolean;
	readonly choices: readonly Choice[];
};

/** A press this soon after a pick by pointer is the same double click, never a confirm. */
export const DOUBLE_MS = 350;

/** What a person has picked and written; nothing of it is sent. */
export type Armed = {
	/** The choice picked; "": none. */
	readonly pick: string;
	readonly by: "key" | "pointer";
	readonly at: number;
	readonly to: string;
	readonly note: string;
};
export const UNARMED: Armed = { pick: "", by: "key", at: 0, to: "", note: "" };

export type ArmedEvent =
	| {
			readonly kind: "pick";
			readonly choice: Choice;
			readonly by: "key" | "pointer";
			readonly at: number;
	  }
	/** Drops the pick; what was written stays. */
	| { readonly kind: "cancel" }
	| { readonly kind: "to"; readonly to: string }
	| { readonly kind: "note"; readonly note: string };

export function armed(now: Armed, event: ArmedEvent): Armed {
	switch (event.kind) {
		case "pick": {
			const { choice, by, at } = event;
			const to = choice.back.includes(now.to) ? now.to : (choice.back[0] ?? "");
			return { ...now, pick: choice.id, by, at, to };
		}
		case "cancel":
			return now.pick === "" ? now : { ...now, pick: "" };
		case "to":
			return { ...now, to: event.to };
		case "note":
			return { ...now, note: event.note };
	}
}

/** The choice the confirm would send: the picked one; for a question in open words the answer, once it is written. */
export function pickedOf(ask: Ask, { pick, note }: Armed): Choice | undefined {
	if (pick !== "") return ask.choices.find(({ id }) => id === pick);
	return ask.free && note.trim() !== "" ? ask.choices[0] : undefined;
}

/** What a press on the confirm does: sends `text`, asks for words first, or nothing. */
export function confirming(
	ask: Ask,
	now: Armed,
	press: { readonly at: number },
	comments: readonly Comment[] = [],
): { readonly text: string; readonly choice: Choice } | "words" | null {
	const choice = pickedOf(ask, now);
	if (choice === undefined) return null;
	if (now.pick !== "" && now.by === "pointer" && press.at - now.at < DOUBLE_MS) return null;
	const note = now.note.trim();
	if (choice.needsReason && note === "" && !(choice.quotes && comments.length > 0)) return "words";
	return { text: choice.send({ note, to: now.to, comments }), choice };
}
