// What an agent of a chat is told of schedules, and what its answer asks for. No agent tool is involved: the answer ends
// with a comment that the chat does not draw, and a card asks the person. Pure.

import { checkValue, lit, obj, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { Kind, LIMITS } from "./schedules.ts";
import { Name, When, whenWords } from "./when.ts";

const OPEN = "<!-- schedule ";
const CLOSE = "-->";

const Text = str({ min: 1, max: LIMITS.proposed });
const id = str({ min: 1, max: 40 });

const Marker = union([
	obj({ do: lit("create"), name: Name, kind: Kind, text: Text, when: When }),
	obj({ do: lit("change"), id, name: opt(Name), kind: opt(Kind), text: opt(Text), when: opt(When) }),
	obj({ do: lit("pause"), id }),
	obj({ do: lit("resume"), id }),
	obj({ do: lit("run"), id }),
	obj({ do: lit("delete"), id }),
]);
export type Marker = Static<typeof Marker>;

/** Whether it is worth reading: most answers are not. */
export const mayAsk = (answer: string): boolean => answer.includes(OPEN);

/** The marker at the end of an answer. Anything that is not exactly one is none: nothing is cut or guessed. */
export function markerIn(answer: string): Marker | undefined {
	const text = answer.trimEnd();
	const at = text.indexOf(OPEN);
	if (at < 0 || at !== text.lastIndexOf(OPEN) || !text.endsWith(CLOSE)) return undefined;
	let value: unknown;
	try {
		value = JSON.parse(text.slice(at + OPEN.length, -CLOSE.length));
	} catch {
		return undefined;
	}
	return checkValue(Marker, value) === undefined ? (value as Marker) : undefined;
}

export type Known = { readonly id: string; readonly name: string; readonly when: When; readonly on: boolean };

/** `clock`: the date and time in `zone`, in words. */
export function hintOf(clock: string, zone: string, schedules: readonly Known[]): string {
	const here = schedules.map(
		(one) => `${one.id} ${JSON.stringify(one.name)} (${whenWords(one.when)}, ${one.on ? "on" : "off"})`,
	);
	return `<schedules>
This is from the page "Work", not from the person. Only if their newest message asks for work at a later time or again and again, or to change, pause, resume, run now or delete one of the schedules below: don't do that work now and don't use tools for it. Answer in one short sentence that they can confirm it below; never say that it is scheduled or done, because nothing is until they confirm. End with one line, exactly in this form:
<!-- schedule {"do":"create","name":"Check dependencies","kind":"chat","text":"Check the dependencies of this project and say what is out of date.","when":{"days":["mon","tue","wed","thu","fri"],"at":"09:00"}} -->
"do": create, change, pause, resume, run or delete; all but create need "id", and change has only what changes.
"kind": "task" when code has to change (in a project it ends in a draft pull request), else "chat". "text": all that an agent needs who has not read this chat.
"when": {"days":["mon","tue","wed","thu","fri","sat","sun"],"at":"HH:MM"}, {"everyHours":1|2|3|4|6|8|12} or {"date":"YYYY-MM-DD","at":"HH:MM"} for once. There is no other kind, such as monthly or every few minutes: say so instead of ending with that line. If the time is not clear, ask instead of ending with that line.
Now it is ${clock} (${zone}). Schedules here: ${here.length === 0 ? "none" : here.join("; ")}.
</schedules>`;
}
