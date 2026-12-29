// Pictures of what stands in the page's way: no Thermoloop, one that does not fit, a reader who is not the owner.
import assert from "node:assert/strict";
import { it } from "node:test";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { COLOR, SIZES, snap, wrong } from "./look.ts";
import { type Patch, world } from "./page.ts";

it(`draws what stands in the page's way (${COLOR})`, { timeout: 200_000 }, async () => {
	const misfits: readonly Patch[] = [
		["extensions/roam/contract.ts", "question: opt(int()),", "question: opt(str()),"],
		["extensions/roam/server/run-list.ts", "question: view.question.id", "question: String(view.question.id)"],
	];
	const cases = [
		["missing", "not installed", { without: true }],
		["misfit", "cannot be read", { patches: misfits, allowWarnings: "the contract does not fit on purpose" }],
		[
			"not-owner",
			"Only the owner",
			{
				as: async (server, context) => {
					const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
					return person(server, { name: "Vera", in: [pi], role: "admin" }, context);
				},
			},
		],
	] as const satisfies readonly (readonly [string, string, Parameters<typeof world>[0]])[];
	for (const [name, words, more] of cases) {
		const it_ = await world({ ...more, colorScheme: COLOR });
		try {
			for (const [size, viewport] of Object.entries(SIZES)) {
				await it_.browser.size(viewport);
				await it_.open();
				await it_.seen(words);
				await snap(it_, name, size);
			}
		} finally {
			await it_.close();
		}
	}
	assert.deepEqual(wrong, [], wrong.join("\n"));
});
