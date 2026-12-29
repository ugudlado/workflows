// The models of a task, and what a start of it asks for. Pure.
//
// The workflow runs each step on the model of its role, else on the standard of task.yaml, and logs what it runs on.
// A role names a model `type/id`; the live list has a provider's id and name only, so the type is known by the name.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { BUILT_IN_PROVIDERS, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";

export type Group = "plan" | "build" | "review";

/** The three picks, and the steps that each one sets. */
export const GROUPS = [
	{ group: "plan", label: "Plan", steps: ["plan"] },
	{ group: "build", label: "Build", steps: ["build"] },
	{ group: "review", label: "Review", steps: ["review", "verify", "plan-review", "check-answer"] },
] as const satisfies readonly { group: Group; label: string; steps: readonly string[] }[];

/** A model as the person picked it, or as a run said it. */
export type Pick = {
	/** The provider that was picked; none: the nearest of `type`. */
	readonly provider?: string;
	readonly type?: string;
	readonly model: string;
	/** Only a level that the person picked. */
	readonly thinking?: ModelChoice["thinking"];
};
export type Picks = Partial<Record<Group, Pick>>;

/** task.yaml of the workflow stays the one place of the standard: keep this the same. */
export const STANDARD: Record<Group, Pick> = {
	plan: { type: "claude-code", model: "opus" },
	build: { type: "claude-code", model: "sonnet" },
	review: { type: "claude-code", model: "fable" },
};

/** The level that runs where the person picked none, as Thermoloop's own default. */
const THINKING = "medium";

/** The Harnesses plugin's providers, by their name. */
const HARNESSES: Readonly<Record<string, string>> = {
	"Claude Code": "claude-code",
	Codex: "codex",
	OpenCode: "opencode",
	Antigravity: "antigravity",
};

export const typeOf = (providerName: string): string | undefined =>
	(Object.hasOwn(HARNESSES, providerName) ? HARNESSES[providerName] : undefined) ??
	BUILT_IN_PROVIDERS.find((one) => one.name === providerName)?.providerType;

const providerWord = (type: string): string =>
	Object.keys(HARNESSES).find((name) => HARNESSES[name] === type) ??
	BUILT_IN_PROVIDERS.find((one) => one.providerType === type)?.name ??
	type;

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

export type Resolved = {
	/** What the picker shows; none: the standard, which is not on offer. */
	readonly choice: ModelChoice | null;
	/** `type/id`, when a task can use it. */
	readonly name: string | undefined;
	readonly thinking: ModelChoice["thinking"] | undefined;
	/** Why it cannot start. */
	readonly why: string | undefined;
};

function resolve(rows: readonly ProviderRows[], pick: Pick): Resolved {
	const offers = (row: ProviderRows) => row.models.some(({ model }) => model === pick.model);
	const row =
		pick.provider === undefined
			? rows.findLast((one) => typeOf(one.providerName) === pick.type && offers(one))
			: rows.find((one) => one.provider === pick.provider && offers(one));
	const provider = row?.provider ?? pick.provider;
	const { thinking } = pick;
	const choice =
		provider === undefined ? null : ({ provider, model: pick.model, thinking: thinking ?? THINKING } as ModelChoice);
	const refused = (why: string): Resolved => ({ choice, name: undefined, thinking, why });
	if (row === undefined) {
		const { type, model } = pick;
		const words =
			type === undefined
				? `The model ${model}`
				: `${providerWord(type)}'s ${type === "claude-code" ? capital(model) : model}`;
		return refused(`${words} is not on offer here. Pick another one to start.`);
	}
	const type = typeOf(row.providerName);
	if (type === undefined)
		return refused(`A task cannot use ${row.providerName}: its type is not known here. Pick another one to start.`);
	return { choice, name: `${type}/${pick.model}`, thinking, why: undefined };
}

export const resolveAll = (rows: readonly ProviderRows[], picks: Picks): Record<Group, Resolved> => ({
	plan: resolve(rows, picks.plan ?? STANDARD.plan),
	build: resolve(rows, picks.build ?? STANDARD.build),
	review: resolve(rows, picks.review ?? STANDARD.review),
});

/** The roles of all six agents and the run's own model (Plan's); or why nothing starts. */
export function requestOf(all: Record<Group, Resolved>) {
	const why = GROUPS.map(({ group }) => all[group].why).find((one) => one !== undefined);
	if (why !== undefined) return { why };
	const roles = Object.fromEntries(
		GROUPS.flatMap(({ group, steps }) => {
			const { name, thinking } = all[group];
			const role = { model: name!, ...(thinking === undefined ? {} : { thinking }) };
			return steps.map((step) => [step, role] as const);
		}),
	);
	// Its level applies to every role that names none, so it is not Plan's picked one.
	const model: ModelChoice = { ...all.plan.choice!, thinking: THINKING };
	return { why: undefined, roles, model };
}

/** The shape of Thermoloop's `keyOf`: words of the text, then 8 characters of an id. Never a slash. */
export function keyOf(text: string, id: string): string {
	const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? ["task"];
	return `${words.join("-").slice(0, 40).replace(/-$/, "")}-${id.slice(-8)}`;
}

/** The models of the steps, from the line that the workflow logs: `Models: plan <type/id>, build <type/id>`. */
export function modelsOf(log: readonly string[]): Readonly<Record<string, string>> | undefined {
	const line = log.find((one) => one.startsWith("Models: "));
	if (line === undefined) return undefined;
	const pairs = line
		.slice("Models: ".length)
		.split(", ")
		.map((one) => one.split(" "))
		.filter((pair): pair is [string, string] => pair.length === 2 && pair[1]!.includes("/"));
	return pairs.length === 0 ? undefined : Object.fromEntries(pairs);
}

/** The line as the run's page says it: the three picks, and a step of Review that runs on another one. */
export function modelWords(models: Readonly<Record<string, string>>): string {
	return GROUPS.flatMap(({ label, steps }) =>
		steps.flatMap((step, at) => {
			const name = models[step];
			if (name === undefined || (at > 0 && name === models[steps[0]])) return [];
			return [`${at === 0 ? label : step} ${name}`];
		}),
	).join(" · ");
}

/** The picks that give a run's models again: none where they are the standard. */
export function picksOf(models: Readonly<Record<string, string>> | undefined): Picks {
	return Object.fromEntries(
		GROUPS.flatMap(({ group, steps }) => {
			const name = models?.[steps[0]];
			if (name === undefined) return [];
			const slash = name.indexOf("/");
			const pick = { type: name.slice(0, slash), model: name.slice(slash + 1) };
			return pick.type === STANDARD[group].type && pick.model === STANDARD[group].model ? [] : [[group, pick]];
		}),
	);
}
