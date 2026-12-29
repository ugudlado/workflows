// What one row of the board says, from what GitHub says about a repository. No I/O: tested as it is.

export type Pull = {
	readonly number: number;
	readonly url: string;
	readonly draft: boolean;
	readonly updatedAt: string;
};

export type Repo = {
	readonly name: string;
	readonly fullName: string;
	readonly url: string;
	readonly pushedAt: string;
	/** `unknown`: the runs could not be read; `none`: there are none. */
	readonly ci: "failing" | "passing" | "running" | "none" | "unknown";
	/** Where the failing run is. */
	readonly failingUrl?: string;
	/** Undefined: the pull requests could not be read. */
	readonly pulls?: readonly Pull[];
};

export type Group = "Failing" | "Waiting on you" | "Moving";

export type Row = {
	readonly name: string;
	readonly fullName: string;
	readonly group: Group;
	readonly health: "red" | "amber" | "green";
	readonly stands: string;
	readonly waiting: string;
	readonly action: { readonly label: string; readonly url: string };
};

export type Board = {
	readonly rows: readonly Row[];
	readonly readAt: string;
	/** What could not be read, in words for a person. */
	readonly troubles: readonly string[];
};

const WEEK = 7 * 24 * 3600 * 1000;
const GROUPS: readonly Group[] = ["Failing", "Waiting on you", "Moving"];
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function rowOf(repo: Repo, now: number): Row {
	const ready = (repo.pulls ?? []).filter((pull) => !pull.draft);
	const idle = ready.filter((pull) => now - Date.parse(pull.updatedAt) > WEEK).length;
	const failing = repo.ci === "failing";
	const notes: string[] = [];
	if (idle > 0) notes.push(`${count(idle, "PR")} idle over a week`);
	if (repo.ci === "none") notes.push("no CI");
	if (repo.ci === "unknown") notes.push("CI not readable");
	if (repo.pulls === undefined) notes.push("PRs not readable");
	const first = ready[0];
	return {
		name: repo.name,
		fullName: repo.fullName,
		group: failing ? "Failing" : first ? "Waiting on you" : "Moving",
		health: failing ? "red" : notes.length > 0 ? "amber" : "green",
		stands: [failing ? "CI failing" : repo.ci === "running" ? "CI running" : "Moving", ...notes].join(" · "),
		waiting: ready.length > 0 ? count(ready.length, "PR") : "",
		action: failing
			? { label: "Fix CI", url: repo.failingUrl ?? `${repo.url}/actions` }
			: first
				? { label: `Open PR #${first.number}`, url: first.url }
				: { label: "Open", url: repo.url },
	};
}

/** Failing first, then what waits for you, then the rest; the latest push first in each. */
export function rowsOf(repos: readonly Repo[], now: number): Row[] {
	return [...repos]
		.sort((a, b) => b.pushedAt.localeCompare(a.pushedAt))
		.map((repo) => rowOf(repo, now))
		.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
}
