// node convert.mjs [workflow.yaml...]: each workflow as one Thermoloop script, in dist/. It goes into `.workflows/scripts/`.
// The role skills come from ugudlado/agent-skills at a commit, whole and unchanged.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";

const REPO = process.env.AGENT_SKILLS ?? join(homedir(), "code/agent-skills");
const COMMIT = process.env.AGENT_SKILLS_REF ?? "14ea2baf9b11b4481d5ccf4f9d8536716f680216";
const HOST = new Set(["check", "ship"]); // the steps that flow.js does itself
const here = (path) => join(import.meta.dirname, path);

/** The text of a role skill without its front matter. */
function skill(name) {
	const text = execFileSync("git", ["-C", REPO, "show", `${COMMIT}:${name}/SKILL.md`], { encoding: "utf8" });

	return text.slice(text.indexOf("\n---\n", 4) + 5).trim();
}

export function convert(file) {
	const { name, summary, steps } = parse(readFileSync(file, "utf8"));
	const ids = new Set(steps.map(({ id }) => id));

	for (const [at, step] of steps.entries()) {
		// The step before it decides for both, and `build` is the one agent whose changes stay.
		if (step.beside && (step.beside !== steps[at - 1]?.id || !steps[at - 1].charter || step.beside === "build" || !step.charter || !steps[at - 1].goto?.verdict || !step.out?.verdict || step.goto || step.back || step.tries))
			throw new Error(`${step.id}: beside is for an agent right after the one that it works beside, not build, and without its own goto, back and tries; both have a verdict`);
		if (!step.gate && !step.charter && !HOST.has(step.id)) throw new Error(`${step.id}: no gate, no charter, and flow.js does not do it`);
		if (step.charter && !step.model) throw new Error(`${step.id}: no model`);
		for (const to of [step.back, ...Object.values(step.goto ?? {}).flatMap(Object.values)]) if (to !== undefined && to !== "end" && !ids.has(to)) throw new Error(`${step.id} goes to ${to}, which is not here`);
	}

	const skills = Object.fromEntries([...new Set(steps.flatMap((step) => step.skills ?? []))].map((each) => [each, skill(each)]));

	const meta = {
		description: summary,
		args: {
			task: { type: "text", description: "What to do or what you want to know, in your words", positional: true, required: true, label: "task" },
			ticket: { type: "string", description: "The ticket, such as ABC-12: it goes in the branch" },
			local: { type: "boolean", description: "Keep the change on this machine: nothing is fetched or pushed, and no pull request is opened" },
		},
		worktree: true,
		exit: { done: 0, stopped: 1, blocked: 1 },
		outline: steps.filter((step) => step.charter).map(({ id }) => ({ kind: "agent", role: id, label: id })),
	};

	return `// Made by convert.mjs from ${name}.yaml and ugudlado/agent-skills ${COMMIT.slice(0, 7)}. Do not edit it here.
export const meta = ${JSON.stringify(meta, null, "\t")};

const FLOW = ${JSON.stringify({ name, steps, skills }, null, "\t")};

${readFileSync(here("flow.js"), "utf8")}`;
}

if (process.argv[1] === import.meta.filename) {
	const files = process.argv.length > 2 ? process.argv.slice(2) : [here("task.yaml")];

	rmSync(here("dist"), { recursive: true, force: true });
	mkdirSync(here("dist"));
	for (const file of files) writeFileSync(here(`dist/${parse(readFileSync(file, "utf8")).name}.js`), convert(file));
}
