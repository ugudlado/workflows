// The models of a task as data (DESIGN-projects.md, criteria 17 to 21). Pure.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { keyOf, modelsOf, modelWords, picksOf, requestOf, resolveAll, typeOf } from "../models.ts";

const row = (provider: string, providerName: string, ...models: string[]) =>
	({ provider, name: provider, providerName, models: models.map((model) => ({ model })) }) as unknown as ProviderRows;
const CLAUDE = row("p1", "Claude Code", "opus", "sonnet", "fable");

describe("the models of a task", () => {
	it("knows a provider's type by its name, and no other", () => {
		assert.deepEqual(["Claude Code", "Codex", "OpenCode", "Antigravity", "Anthropic"].map(typeOf), [
			"claude-code",
			"codex",
			"opencode",
			"antigravity",
			"anthropic",
		]);
		assert.deepEqual(["Faux", "constructor", ""].map(typeOf), [undefined, undefined, undefined]);
	});

	it("asks for all six agents, also for the standard, and Plan's model as the run's", () => {
		const got = requestOf(resolveAll([CLAUDE, row("p2", "Claude Code", "sonnet")], {}));
		assert.deepEqual(got.roles, {
			plan: { model: "claude-code/opus" },
			build: { model: "claude-code/sonnet" },
			review: { model: "claude-code/fable" },
			verify: { model: "claude-code/fable" },
			"plan-review": { model: "claude-code/fable" },
			"check-answer": { model: "claude-code/fable" },
		});
		assert.deepEqual(got.model, { provider: "p1", model: "opus", thinking: "medium" });
		// The nearest provider of a type is the last one that offers the model.
		assert.equal(resolveAll([CLAUDE, row("p2", "Claude Code", "sonnet")], {}).build.choice!.provider, "p2");
	});

	it("sends a level only where the person picked one, and Plan's does not reach the others", () => {
		const got = requestOf(resolveAll([CLAUDE], { plan: { provider: "p1", model: "opus", thinking: "high" } }));
		assert.deepEqual(
			[got.roles!.plan, got.roles!.build],
			[{ model: "claude-code/opus", thinking: "high" }, { model: "claude-code/sonnet" }],
		);
		assert.equal(got.model!.thinking, "medium");
	});

	it("starts nothing with a model that is not on offer or of a type it cannot name", () => {
		const gone = requestOf(resolveAll([row("p1", "Claude Code", "opus", "sonnet")], {}));
		assert.equal(gone.why, "Claude Code's Fable is not on offer here. Pick another one to start.");
		assert.equal(gone.roles, undefined);
		const picked = requestOf(resolveAll([CLAUDE], { build: { provider: "p9", model: "gpt" } }));
		assert.equal(picked.why, "The model gpt is not on offer here. Pick another one to start.");
		const odd = requestOf(resolveAll([CLAUDE, row("p3", "Mine", "m")], { build: { provider: "p3", model: "m" } }));
		assert.equal(odd.why, "A task cannot use Mine: its type is not known here. Pick another one to start.");
	});

	it("reads the logged line, also an id with a slash, and gives the picks again", () => {
		const line =
			"Models: plan claude-code/opus, check-answer claude-code/fable, plan-review claude-code/fable, build openrouter/a/b, review claude-code/opus";
		const models = modelsOf(["build: it went back", line])!;
		assert.equal(models.build, "openrouter/a/b");
		assert.equal(
			modelWords(models),
			"Plan claude-code/opus · Build openrouter/a/b · Review claude-code/opus · plan-review claude-code/fable · check-answer claude-code/fable",
		);
		assert.deepEqual(picksOf(models), {
			build: { type: "openrouter", model: "a/b" },
			review: { type: "claude-code", model: "opus" },
		});
		// The goal check on another model than the review is said too; an older run has none.
		assert.match(modelWords({ ...models, verify: "codex/gpt" }), / · verify codex\/gpt · /);
		assert.equal(modelsOf(["build: a note"]), undefined);
		assert.deepEqual(picksOf(undefined), {});
	});

	it("makes a key of the words and the id, never with a slash", () => {
		assert.equal(keyOf("Fix a/b: the List!", "0000000012345678"), "fix-a-b-the-list-12345678");
		assert.equal(keyOf("ß", "0000000012345678"), "task-12345678");
		assert.ok(keyOf("word ".repeat(30), "0000000012345678").length <= 49);
	});
});
