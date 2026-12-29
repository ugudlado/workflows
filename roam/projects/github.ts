// Reads GitHub over REST. Actions runs, not check runs: a fine-grained token cannot read those. A fine-grained token
// reaches one owner, so there can be several, one for each account or organization.

import type { Repo } from "./board.ts";

export type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export type Settings = {
	readonly tokens: readonly string[];
	/** `owner/name` of the repositories on the board; none: every recent one. */
	readonly only?: readonly string[];
	/** `owner/name` of repositories to leave out. */
	readonly hide: readonly string[];
	/** Repositories with no push for longer than this are left out. */
	readonly days: number;
	/** What is wrong with the files. */
	readonly troubles?: readonly string[];
};

const API = "https://api.github.com";
const FAILED = new Set(["failure", "timed_out", "startup_failure"]);

type RepoJson = {
	name: string;
	full_name: string;
	html_url: string;
	pushed_at: string | null;
	archived: boolean;
	fork: boolean;
	default_branch: string;
};
type RunJson = {
	workflow_id: number;
	status: string;
	conclusion: string | null;
	html_url: string;
	event?: string;
	head_repository?: { full_name: string } | null;
};
type PullJson = { number: number; html_url: string; draft: boolean; updated_at: string };

async function get<T>(fetch: Fetch, token: string, path: string): Promise<T> {
	const answer = await fetch(`${API}${path}`, {
		headers: {
			Accept: "application/vnd.github+json",
			Authorization: `Bearer ${token}`,
			"User-Agent": "pi-roam-projects-board",
			"X-GitHub-Api-Version": "2022-11-28",
		},
		signal: AbortSignal.timeout(20_000),
	});
	if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
	return (await answer.json()) as T;
}

/** The latest finished or running run of each workflow decides; runs come newest first. */
export function ciOf(runs: readonly RunJson[]): Pick<Repo, "ci" | "failingUrl"> {
	const seen = new Set<number>();
	let running = false;
	let passed = false;
	for (const run of runs) {
		if (seen.has(run.workflow_id)) continue;
		if (run.status !== "completed") {
			// The run before this one still says how the branch stands.
			running = true;
			continue;
		}
		const failed = FAILED.has(run.conclusion ?? "");
		// Cancelled, skipped, neutral and the like say nothing: the run before does.
		if (!failed && run.conclusion !== "success") continue;
		seen.add(run.workflow_id);
		if (failed) return { ci: "failing", failingUrl: run.html_url };
		passed = true;
	}
	return { ci: running ? "running" : passed ? "passing" : "none" };
}

async function repoOf(fetch: Fetch, token: string, repo: RepoJson): Promise<Repo> {
	const [runs, pulls] = await Promise.allSettled([
		get<{ workflow_runs: RunJson[] }>(
			fetch,
			token,
			`/repos/${repo.full_name}/actions/runs?branch=${encodeURIComponent(repo.default_branch)}&per_page=100`,
		),
		get<PullJson[]>(fetch, token, `/repos/${repo.full_name}/pulls?state=open&per_page=100`),
	]);
	return {
		name: repo.name,
		fullName: repo.full_name,
		url: repo.html_url,
		pushedAt: repo.pushed_at ?? "",
		...(runs.status === "fulfilled"
			? ciOf(
					// A fork's pull request from its own `main` is not this branch.
					runs.value.workflow_runs.filter(
						(run) =>
							!run.event?.startsWith("pull_request") &&
							(run.head_repository?.full_name ?? repo.full_name) === repo.full_name,
					),
				)
			: { ci: "unknown" as const }),
		...(pulls.status === "fulfilled"
			? {
					pulls: pulls.value.map((pull) => ({
						number: pull.number,
						url: pull.html_url,
						draft: pull.draft,
						updatedAt: pull.updated_at,
					})),
				}
			: {}),
	};
}

export async function readRepos(
	fetch: Fetch,
	settings: Settings,
	now: number,
): Promise<{ repos: Repo[]; troubles: string[] }> {
	const found = new Map<string, { token: string; repo: RepoJson }>();
	const troubles: string[] = [...(settings.troubles ?? [])];
	const since = now - settings.days * 24 * 3600 * 1000;
	const only = new Set(settings.only?.map((name) => name.toLowerCase()));
	const unseen = new Set(only);
	for (const [index, token] of settings.tokens.entries()) {
		try {
			const listed = await get<RepoJson[]>(fetch, token, "/user/repos?sort=pushed&per_page=100");
			for (const repo of listed) {
				unseen.delete(repo.full_name.toLowerCase());
				if (repo.archived || repo.fork || settings.hide.includes(repo.full_name)) continue;
				if (repo.pushed_at === null) continue;
				// A named repository stays however quiet it is.
				if (only.size > 0 ? !only.has(repo.full_name.toLowerCase()) : Date.parse(repo.pushed_at) < since) continue;
				if (!found.has(repo.full_name)) found.set(repo.full_name, { token, repo });
			}
		} catch (error) {
			troubles.push(`Token ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	if (unseen.size > 0) troubles.push(`No token lists ${[...unseen].join(", ")} ("only" in config.json).`);
	const repos: Repo[] = [];
	const waiting = [...found.values()];
	// A few at a time: GitHub slows down a caller that asks for everything at once.
	for (let at = 0; at < waiting.length; at += 5)
		repos.push(...(await Promise.all(waiting.slice(at, at + 5).map((one) => repoOf(fetch, one.token, one.repo)))));
	return { repos, troubles };
}
