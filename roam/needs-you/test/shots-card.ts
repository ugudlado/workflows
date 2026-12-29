// Pictures of the card in a chat: a new task, a change and a delete, wide and on a phone, each checked (look.ts). Dark:
// NEEDS_YOU_DARK=1.
import assert from "node:assert/strict";
import { it } from "node:test";
import { COLOR, SIZES, snap, wrong } from "./look.ts";
import { WIDE } from "./page.ts";
import { scheduled } from "./schedules-world.ts";
import { KNOWS_FAUX, STANDARD_ON_FAUX } from "./task-world.ts";

const line = (marker: object) => `You can confirm it below.\n\n<!-- schedule ${JSON.stringify(marker)} -->`;
const text = "Find the slowest test and make it faster without testing less. Say what made it slow.";

it("draws the card", { timeout: 110_000 }, async () => {
	const w = await scheduled({ product: [KNOWS_FAUX, STANDARD_ON_FAUX], viewport: WIDE, colorScheme: COLOR });
	try {
		const place = await w.project("cyrus-sandbox-app");
		const id = await w.add(place, { name: "Say what changed", when: { days: ["mon"], at: "09:00" } });
		const markers = {
			new: { do: "create", name: "Speed up the tests", kind: "task", text, when: { everyHours: 12 } },
			change: {
				do: "change",
				id,
				name: "Say what changed since Friday",
				text,
				when: { days: ["fri"], at: "17:30" },
			},
			delete: { do: "delete", id },
		};
		for (const [name, marker] of Object.entries(markers)) {
			const chat = await w.chat(place, "Ask", await w.scripted(`Model ${name}`, [line(marker)]));
			await w.send(chat, "please");
			for (const [size, viewport] of Object.entries(SIZES)) {
				await w.browser.size(viewport);
				await w.page.open(`/-/chat/${chat}?app=ugudlado.needsyou.home`);
				await w.until(`document.querySelector("[data-proposal] button")?.disabled === false`);
				await w.browser.evaluate(
					`document.querySelector("[data-proposal]").scrollIntoView({ block: "center" }), 1`,
				);
				await snap(w, `card-${name}`, size);
			}
		}
		assert.deepEqual(wrong, []);
	} finally {
		await w.close();
	}
});
