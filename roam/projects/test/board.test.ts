import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type Repo, rowsOf } from "../board.ts";
import { boardCache, FLOOR_MS, KEEP_MS } from "../cache.ts";
import { ciOf, type Fetch, readRepos } from "../github.ts";
import { readSettings } from "../settings.ts";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const repo = (name: string, more: Partial<Repo> = {}): Repo => ({
	name,
	fullName: `me/${name}`,
	url: `https://github.com/me/${name}`,
	pushedAt: "2026-12-29T00:00:00Z",
	ci: "passing",
	pulls: [],
	...more,
});
const pull = (number: number, more = {}) => ({
	number,
	url: `https://github.com/me/x/pull/${number}`,
	draft: false,
	updatedAt: "2026-12-29T00:00:00Z",
	...more,
});
const run = (workflow: number, conclusion: string | null, status = "completed") => ({
	workflow_id: workflow,
	status,
	conclusion,
	html_url: `https://run/${workflow}/${conclusion}`,
});

describe("rows", () => {
	it("puts failing first, then waiting, then moving", () => {
		const rows = rowsOf(
			[repo("calm"), repo("waits", { pulls: [pull(4)] }), repo("broken", { ci: "failing", pulls: [pull(1)] })],
			NOW,
		);
		assert.deepEqual(
			rows.map((row) => [row.name, row.group, row.health, row.action.label]),
			[
				["broken", "Failing", "red", "Fix CI"],
				["waits", "Waiting on you", "green", "Open PR #4"],
				["calm", "Moving", "green", "Open"],
			],
		);
	});
	it("leaves drafts out, and says what is idle or unreadable", () => {
		const [draft] = rowsOf([repo("d", { pulls: [pull(1, { draft: true })] })], NOW);
		assert.equal(draft?.group, "Moving");
		const [old] = rowsOf([repo("o", { pulls: [pull(1, { updatedAt: "2026-12-01T00:00:00Z" })] })], NOW);
		assert.equal(old?.stands, "Moving · 1 PR idle over a week");
		const { pulls: _, ...unread } = repo("u", { ci: "unknown" });
		assert.equal(rowsOf([unread], NOW)[0]?.stands, "Moving · CI not readable · PRs not readable");
	});
});

describe("CI", () => {
	it("goes by each workflow's latest finished run", () => {
		assert.equal(ciOf([run(1, "success"), run(1, "failure")]).ci, "passing");
		assert.equal(ciOf([run(1, "success"), run(2, "failure")]).ci, "failing");
		assert.equal(ciOf([run(1, null, "in_progress"), run(1, "failure")]).ci, "failing");
		assert.equal(ciOf([run(1, "cancelled"), run(1, "failure")]).ci, "failing");
		assert.equal(ciOf([run(1, null, "queued"), run(1, "success")]).ci, "running");
		assert.equal(ciOf([run(1, "neutral"), run(1, "failure")]).ci, "failing");
		assert.equal(ciOf([]).ci, "none");
	});
});

const listed = (name: string, more = {}) => ({
	name,
	full_name: `me/${name}`,
	html_url: `https://github.com/me/${name}`,
	pushed_at: "2026-12-28T00:00:00Z",
	archived: false,
	fork: false,
	default_branch: "main",
	...more,
});
function github(repos: object[], seen: string[] = []): Fetch {
	return async (url, init) => {
		seen.push(url);
		if (init.headers.Authorization === "Bearer bad") return new Response("", { status: 401 });
		if (url.includes("/user/repos")) return Response.json(repos);
		if (url.includes("/actions/runs")) return Response.json({ workflow_runs: [run(1, "success")] });
		return new Response("", { status: 403 });
	};
}

describe("reading GitHub", () => {
	it("leaves out archived, forked, hidden and quiet repositories, and keeps going past what it may not read", async () => {
		const fetch = github([
			listed("kept"),
			listed("old", { pushed_at: "2025-01-01T00:00:00Z" }),
			listed("gone", { archived: true }),
			listed("theirs", { fork: true }),
			listed("hidden"),
		]);
		const read = await readRepos(fetch, { tokens: ["bad", "good"], hide: ["me/hidden"], days: 90 }, NOW);
		assert.deepEqual(
			read.repos.map((one) => [one.name, one.ci, one.pulls]),
			[["kept", "passing", undefined]],
		);
		assert.deepEqual(read.troubles, ["Token 1: GitHub answered 401"]);
	});
	it("keeps to the named repositories, however quiet", async () => {
		const fetch = github([listed("a"), listed("b", { pushed_at: "2025-01-01T00:00:00Z" })]);
		const read = await readRepos(fetch, { tokens: ["good"], only: ["me/b"], hide: [], days: 90 }, NOW);
		assert.deepEqual(
			read.repos.map((one) => one.name),
			["b"],
		);
	});
	it("matches named repositories in any case, and says which it did not find", async () => {
		const read = await readRepos(
			github([listed("a")]),
			{ tokens: ["good"], only: ["ME/A", "me/typo"], hide: [], days: 90 },
			NOW,
		);
		assert.deepEqual(
			read.repos.map((one) => one.name),
			["a"],
		);
		assert.deepEqual(read.troubles, ['No token lists me/typo ("only" in config.json).']);
	});
	it("asks GitHub once while the board is fresh, and again when asked to", async () => {
		const seen: string[] = [];
		let now = NOW;
		const board = boardCache(
			github([listed("a")], seen),
			async () => ({ tokens: ["good"], hide: [], days: 90 }),
			() => now,
		);
		await board(false);
		await board(false);
		assert.equal(seen.length, 3);
		await board(true);
		assert.equal(seen.length, 3);
		now += FLOOR_MS;
		await board(true);
		assert.equal(seen.length, 6);
		now += KEEP_MS;
		await board(false);
		assert.equal(seen.length, 9);
	});
	it("says so when there is no token", async () => {
		const board = boardCache(github([]), async () => ({ tokens: [], hide: [], days: 90 }));
		assert.equal(await board(false), "no token");
	});
});

describe("settings", () => {
	it("says so when a file cannot be read", async () => {
		const folder = await mkdtemp(join(tmpdir(), "board-"));
		await mkdir(join(folder, "config.json"));
		assert.deepEqual((await readSettings(folder)).troubles, ["config.json cannot be read (EISDIR)."]);
	});
	it("reads one token a line and the hidden list, and works with neither file", async () => {
		const folder = await mkdtemp(join(tmpdir(), "board-"));
		assert.deepEqual(await readSettings(folder), { troubles: [], tokens: [], only: [], hide: [], days: 90 });
		await writeFile(join(folder, "token"), "# mine\none\n\ntwo\n", { mode: 0o600 });
		await writeFile(join(folder, "config.json"), '{"hide":["me/x",3],"days":30}');
		assert.deepEqual(await readSettings(folder), {
			troubles: [],
			tokens: ["one", "two"],
			only: [],
			hide: ["me/x"],
			days: 30,
		});
		await chmod(join(folder, "token"), 0o644);
		await writeFile(join(folder, "config.json"), "{");
		const open = await readSettings(folder);
		assert.deepEqual([open.tokens, open.troubles?.length, open.days], [[], 2, 90]);
	});
});
