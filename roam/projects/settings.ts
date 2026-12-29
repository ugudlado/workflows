// The board's two files, in the Pi's own user's home, where the agents' user cannot read them.
//   ~/.config/projects-board/token        one GitHub token a line
//   ~/.config/projects-board/config.json  { "only": ["owner/name"], "hide": [], "days": 90 }

import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { Settings } from "./github.ts";

export const folder = () => join(homedir(), ".config", "projects-board");

/** A missing file is empty; one that cannot be read is said in `troubles`. */
async function textOf(file: string, troubles: string[]): Promise<string> {
	try {
		return await readFile(file, "utf8");
	} catch (error) {
		const { code } = error as NodeJS.ErrnoException;
		if (code !== "ENOENT") troubles.push(`${basename(file)} cannot be read (${code}).`);
		return "";
	}
}

/** Whether others on the machine could read the file. */
async function exposedTo(file: string): Promise<boolean> {
	try {
		return ((await stat(file)).mode & 0o077) !== 0;
	} catch {
		return false;
	}
}

function configOf(text: string): { only?: unknown; hide?: unknown; days?: unknown; trouble?: string } {
	try {
		return (JSON.parse(text || "{}") ?? {}) as { only?: unknown; hide?: unknown; days?: unknown };
	} catch {
		return { trouble: "config.json is not valid JSON; its settings are ignored." };
	}
}

const namesOf = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];

export async function readSettings(from: string = folder()): Promise<Settings> {
	const file = join(from, "token");
	const troubles: string[] = [];
	const exposed = await exposedTo(file);
	if (exposed) troubles.push("The token file is open to other users: chmod 600 it. It is not used until then.");
	const tokens = (exposed ? "" : await textOf(file, troubles))
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "" && !line.startsWith("#"));
	const config = configOf(await textOf(join(from, "config.json"), troubles));
	if (config.trouble) troubles.push(config.trouble);
	return {
		troubles,
		tokens,
		only: namesOf(config.only),
		hide: namesOf(config.hide),
		days: typeof config.days === "number" && config.days > 0 ? config.days : 90,
	};
}
