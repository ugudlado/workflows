import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openPage, owner, person } from "@earendil-works/pi-roam/v1/testing";
import { BOARD_PATH, ProjectsApp } from "../plugin.ts";

const repo = (name: string) => ({
	name,
	full_name: `me/${name}`,
	html_url: `https://github.com/me/${name}`,
	pushed_at: new Date().toISOString(),
	archived: false,
	fork: false,
	default_branch: "main",
});

it("draws the board wide and on a phone", async () => {
	const home = mkdtempSync(join(tmpdir(), "board-home-"));
	mkdirSync(join(home, ".config", "projects-board"), { recursive: true });
	writeFileSync(join(home, ".config", "projects-board", "token"), "test\n", { mode: 0o600 });
	process.env.HOME = home;
	const real = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const url = String(input);
		if (!url.startsWith("https://api.github.com")) return real(input, init);
		if (url.includes("/user/repos"))
			return Response.json([repo("broken-app"), repo("waiting-site"), repo("calm-tool-with-a-long-name")]);
		if (url.includes("/actions/runs"))
			return Response.json({
				workflow_runs: [
					{
						workflow_id: 1,
						status: "completed",
						conclusion: url.includes("broken") ? "failure" : "success",
						html_url: "https://github.com/me/x/actions/runs/1",
					},
				],
			});
		return Response.json(
			url.includes("waiting")
				? [
						{
							number: 7,
							html_url: "https://github.com/me/x/pull/7",
							draft: false,
							updated_at: "2026-01-01T00:00:00Z",
						},
					]
				: [],
		);
	};
	const page = await openPage(
		{
			plugins: [fileURLToPath(new URL("../", import.meta.url))],
			as: owner,
			viewport: { width: 1440, height: 900, phone: false },
		},
		context,
	);
	const shots = process.env.BOARD_SHOTS!;
	for (const [name, viewport] of [
		["wide", { width: 1440, height: 900, phone: false }],
		["phone", { width: 390, height: 844, phone: true }],
	] as const) {
		await page.browser.size(viewport);
		await page.open(`?app=${ProjectsApp}`);
		await page.browser.wait(`document.body.innerText.includes("broken-app")`);
		// The dot and the name keep their places.
		const widths = await page.browser.evaluate<number[]>(
			`[...document.querySelectorAll("li")].flatMap((row) => [row.children[0].offsetWidth, row.children[1].offsetWidth])`,
		);
		assert.ok(
			widths.every((width, at) => (at % 2 === 0 ? width === 8 : width > 120)),
			widths.join(),
		);
		await page.browser.screenshot(join(shots, `board-${name}.png`));
		// Fix opens a new chat with what is wrong written in its box.
		await page.browser.evaluate(`[...document.querySelectorAll("li button")][0].click()`);
		await page.browser.wait(
			`document.body.innerText.includes("CI is failing on the default branch of me/broken-app")`,
		);
		await page.browser.screenshot(join(shots, `fix-${name}.png`));
	}

	// The owner's page may read the board; someone invited to the Pi is a person too, and may not.
	const status = `fetch("${BOARD_PATH}", { headers: { Authorization: "Bearer " + localStorage.getItem("pi.sign-in") } }).then((a) => a.status)`;
	assert.equal(await page.browser.evaluate<number>(status), 200);
	const guest = await openPage(
		{
			plugins: [fileURLToPath(new URL("../", import.meta.url))],
			as: (server, ctx) => person(server, { name: "Ann" }, ctx),
			viewport: { width: 1440, height: 900, phone: false },
		},
		context,
	);
	await guest.open("/");
	await guest.browser.wait(`localStorage.getItem("pi.sign-in")`);
	assert.equal(await guest.browser.evaluate<number>(status), 403);
});
