// What the tests of the list share: a chat that asks, one with a new answer, and where a thread stands.
import { agentTool, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import type { World } from "./page.ts";

export const FIELD = '[data-composer-field] [contenteditable="true"]';
export const SEND = "[data-composer-send]:not([disabled])";

/** What a model says to ask the person a question, as an agent does. */
export const ASKS = [
	callAnswer("codemode", {
		code: `return await tools.${agentTool(Workspace.name, "ask")}({ question: "Which colour?" });`,
	}),
	"Asked.",
];

export const chatRow = (session: string) => `[data-chat="${session}"]`;
export const need = (row: string) => `[data-group="needs"] ${row}`;
export const under = (place: string, row: string) => `[data-place="${place}"] ${row}`;
export const has = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
export const textOf = (selector: string, text: string) =>
	`${has(selector)}?.textContent.includes(${JSON.stringify(text)})`;
export const keysOf = (selector: string) =>
	`[...document.querySelectorAll(${JSON.stringify(selector)})].map((one) => one.dataset.run ?? one.dataset.chat)`;

/** As `World.seen`, but not for ever. */
export const says = ({ until }: World, text: string, within = "main") => until(textOf(within, text));

/** A chat that has asked its question. */
export async function asking({ chat, scripted, send }: World, place: WorkspaceId, name: string) {
	const session = await chat(place, name, await scripted(`Asker ${name}`, ASKS));
	await send(session, "Ask me");
	return session;
}

/** Writes in the composer of the chat that is open, and sends it. */
export async function write({ browser, until, settle }: World, text: string) {
	await until(`${has(FIELD)}?.checkVisibility() === true`);
	await browser.type(FIELD, text);
	await settle(300);
	await browser.click(SEND);
}

/** A chat whose first answer was read, and whose second came while nobody looked. */
export async function unreadChat(it_: World, place: WorkspaceId, name: string) {
	const { chat, scripted, send, page, until, settle, open } = it_;
	const session = await chat(place, name, await scripted(`Talker ${name}`, ["First answer.", "Second answer."]));
	await page.open(`/-/chat/${session}?app=ugudlado.needsyou.home`);
	await write(it_, "Hello");
	await until('document.body.innerText.includes("First answer.")');
	await settle(2_000);
	await open();
	await until(has(chatRow(session)));
	await send(session, "Again");
	await until(textOf(chatRow(session), "New answer"));
	return session;
}

export const FILTER = '[aria-label="Filter and group"]';
const items = `[...document.querySelectorAll("[data-filter-menu] [role^=menuitem]")]`;

/** Presses an entry of the list's menu, by all of its text, and closes the menu. A project's text is its letter and name. */
export async function choose({ browser, until }: World, ...labels: string[]) {
	for (const label of labels) {
		await until(has(FILTER));
		if (await browser.evaluate(`!${has("[data-filter-menu]")}`)) await browser.evaluate(`${has(FILTER)}.click()`);
		const item = `${items}.find((one) => one.textContent === ${JSON.stringify(label)})`;
		await until(`!!${item}`);
		await browser.evaluate(`${item}.click()`);
	}
	await browser.evaluate(
		`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); 1`,
	);
	await until(`!${has("[data-filter-menu]")}`);
}

export const byProject = (world: World) => choose(world, "Project");
