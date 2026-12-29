// New thread's task (DESIGN-projects.md, criteria 8, 18 to 21, 28 and 29). A real server: what a press starts is read
// from the runs, and what a step ran on from its conversation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type World, world } from "./page.ts";
import {
	AREA,
	form,
	KNOWS_FAUX,
	piFolder,
	REFUSES,
	rowsOf,
	STANDARD_ON_FAUX,
	SUBMIT,
	taskIn,
	textIn,
	usedBy,
} from "./task-world.ts";
import { approvalQuestion } from "./texts.ts";
import { byProject } from "./threads-world.ts";

const APPROVAL = [["approve-plan", approvalQuestion("Say hello.", "Sound.")]] as const;
const FAUX = { product: [KNOWS_FAUX, STANDARD_ON_FAUX] };
const main = textIn("main");
/** How a run of the test's task ended. */
const report = async (it_: World, key: string) => {
	const run = await it_.view(key);
	return (run.result as { report: string[] }).report;
};

describe("a task from New thread", () => {
	it("starts once by a press, a held key never, and keeps a refused text", { timeout: 110_000 }, async () => {
		const it_ = await world({ product: FAUX.product, patches: [REFUSES] });
		const { browser, project, until, settle, press } = it_;
		const { area, openNew, write, startable, send, opened } = form(it_);
		try {
			const work = await project("Work");
			taskIn(it_);
			await openNew(work);
			await write("Greet by name");
			await startable();
			await press("Enter");
			await send({ repeat: true });
			await settle(1_000);
			assert.equal((await rowsOf(it_)).length, 0);
			assert.equal(await area(), "Greet by name\n");

			process.env.NEEDS_YOU_REFUSE = "1";
			await send();
			await until(`${main}.includes("Not started. ") && ${main}.includes("refused by the test")`);
			assert.equal(await area(), "Greet by name\n");
			delete process.env.NEEDS_YOU_REFUSE;
			// Two presses at once are one run.
			await startable();
			await browser.evaluate(
				`(() => { const it = document.querySelector('${SUBMIT}'); it.click(); it.click(); })()`,
			);
			const first = await opened();
			await settle(1_000);
			assert.deepEqual(
				(await rowsOf(it_)).map(({ key }) => key),
				[first],
			);
			assert.match(first, /^greet-by-name-[0-9a-f]{8}$/);
			assert.equal((await it_.view(first)).workflow, "task");

			// The same words again are a second task.
			await openNew(work);
			assert.equal(await area(), "");
			await write("Greet by name");
			await startable();
			await send();
			assert.notEqual(await opened(), first);
			assert.equal((await rowsOf(it_)).length, 2);
			assert.deepEqual(browser.errors, []);
		} finally {
			delete process.env.NEEDS_YOU_REFUSE;
			await it_.close();
		}
	});

	it("keeps what is written and picked while a start is on its way", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, until, settle } = it_;
		const { area, openNew, write, startable, send } = form(it_);
		const slowly = async (text: string, meanwhile: () => Promise<unknown>, runs: number) => {
			await write(text);
			await startable();
			await browser.evaluate(`window.holding = ${JSON.stringify(text)}`);
			await send();
			await until("window.held.length > 0");
			// A slow server is not a press that did nothing.
			await until(`document.querySelector('${SUBMIT}').innerText === "Starting…"`);
			await meanwhile();
			await browser.evaluate("window.letGo()");
			for (let n = 0; n < 50 && (await rowsOf(it_)).length < runs; n++) await settle(100);
			assert.equal((await rowsOf(it_)).length, runs);
			await settle(1_000);
		};
		try {
			const work = await project("Work");
			taskIn(it_);
			await openNew(work);
			await slowly("Greet by name", () => browser.type(AREA, "The next one"), 1);
			assert.equal(await area(), "Greet by nameThe next one");
			// Nor is a chat that is being written taken away.
			await slowly(
				"The second one",
				() =>
					browser.evaluate(
						`[...document.querySelectorAll('[aria-label="Kind of thread"] button, [aria-label="Kind of thread"] [role=radio]')].at(-1).click()`,
					),
				2,
			);
			assert.equal(await browser.evaluate(`!!document.querySelector('${AREA}')`), false);
			assert.equal(await browser.evaluate("location.pathname"), `/-/project/${work}`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("runs each step on the model that shows, over what config.json says", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, until } = it_;
		const { openNew, write, startable, pick, send, opened } = form(it_);
		try {
			const work = await project("Work");
			// A build role of the project's own, which the page's must beat.
			taskIn(it_, { config: { roles: { build: { model: "faux/faux-1" } } } });
			await openNew(work);
			await write("Count the words");
			await pick("build", "faux-thinking");
			await startable();
			await send();
			const key = await opened();
			await until(
				`${textIn("[data-models]")}.includes("Plan faux/faux-1 · Build faux/faux-thinking · Review faux/faux-1")`,
			);
			await until(`${main}.includes("It is done.")`);
			assert.deepEqual(
				(await usedBy(it_, key)).map(([label, model]) => [label, model]),
				[
					["plan", "faux-1"],
					["build", "faux-thinking"],
				],
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("says why a run failed, and starts it again with its text and models", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, until } = it_;
		const { area, openNew, write, startable, click, pick, send, opened } = form(it_);
		try {
			const work = await project("Work");
			taskIn(it_);
			await openNew(work);
			await write("Make it fail");
			await pick("review", "faux-thinking");
			await startable();
			await send();
			const first = await opened();
			await until(`${main}.includes("this machine has no such model")`);
			await click("Start again");
			await until(`!!document.querySelector('${AREA}')`);
			assert.equal(await area(), "Make it fail");
			await until(`${textIn('[data-pick="review"]')}.includes("faux-thinking")`);
			assert.equal(await browser.evaluate("location.pathname"), `/-/project/${work}`);
			// A press is what starts it, and it is another run.
			assert.equal((await rowsOf(it_)).length, 1);
			await startable();
			await send();
			assert.notEqual(await opened(), first);

			// On a device that has not its text, the field says so.
			// The sign-in stays.
			await browser.evaluate(
				`Object.keys(localStorage).filter((key) => key.includes("started")).forEach((key) => localStorage.removeItem(key))`,
			);
			await it_.open(first);
			await until(`[...document.querySelectorAll("button")].some((one) => one.textContent === "Start again")`);
			await click("Start again");
			await until(`${main}.includes("This device does not have the text of that run.")`);
			assert.equal(await area(), "");
		} finally {
			await it_.close();
		}
	});

	it("names a model of the standard that is not on offer, and starts nothing", { timeout: 110_000 }, async () => {
		const it_ = await world({ product: [KNOWS_FAUX] });
		const { browser, project, until, settle } = it_;
		const { openNew, write, pick, send } = form(it_);
		try {
			const work = await project("Work");
			taskIn(it_);
			await openNew(work);
			await write("Greet by name");
			await until(`${main}.includes("Claude Code's Fable is not on offer here. Pick another one to start.")`);
			await send();
			await settle(1_000);
			assert.equal((await rowsOf(it_)).length, 0);
			await pick("plan", "faux-1");
			await pick("build", "faux-1");
			await send();
			await settle(1_000);
			// Review is still the standard's.
			assert.equal((await rowsOf(it_)).length, 0);
			await pick("review", "faux-1");
			await until(`${main}.includes("the review is then less independent")`);
			assert.equal(await browser.evaluate(`${main}.includes("not on offer")`), false);
		} finally {
			await it_.close();
		}
	});

	it("answers and starts nothing while a model's list is open", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, ask, until, settle, press } = it_;
		const { openNew, write, startable, click } = form(it_);
		try {
			const work = await project("Work");
			taskIn(it_);
			await ask("one", "Greet by name", APPROVAL, { place: work });
			await openNew(work);
			await write("Another one");
			await startable();
			await click("Change");
			await until(`!!document.querySelector('[data-pick="build"] button')`);
			await browser.click('[data-pick="build"] button[aria-label="Model"]');
			await until(`!!document.querySelector("[role=option]")`);
			await press("1", "Digit1");
			await press("r", "KeyR");
			await press("Enter");
			await settle(1_000);
			assert.equal((await rowsOf(it_)).length, 1);
			assert.equal((await it_.view("one")).question?.id, 1);
		} finally {
			await it_.close();
		}
	});
});

describe("the project of a new task", () => {
	/** A second folder, a Git repository when `git`. */
	const folder = ({ cwd }: World, name: string, git = false) => {
		const path = join(realpathSync(join(cwd, "..")), name);
		mkdirSync(path);
		if (git) {
			const run = (...args: string[]) =>
				execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: path });
			run("init", "-q", "-b", "main");
			run("commit", "-q", "--allow-empty", "-m", "start");
		}
		return path;
	};

	it("is the one in the heading at the press, with its hold and its folder", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, until, settle, open } = it_;
		const { area, openNew, write, startable, pick, send, opened } = form(it_);
		try {
			const there = folder(it_, "other");
			const work = await project("Work");
			const other = await project("Other", there);
			taskIn(it_);
			taskIn({ ...it_, cwd: there });
			await openNew(work);
			await write("Greet by name");
			await pick("build", "faux-thinking");
			await startable();
			// What reads the other project is held back: its hold, and its folder.
			await browser.evaluate(`window.holding = ${JSON.stringify(other)}`);
			await browser.evaluate(`document.querySelector('[aria-label="Project: Work"]').click()`);
			await until(`!!document.querySelector("[data-where-menu]")`);
			await browser.evaluate(
				`[...document.querySelectorAll("[role=menuitemradio]")].find((one) => one.textContent === "Other")?.click()`,
			);
			await until(`!!document.querySelector('[aria-label="Project: Other"]')`);
			await until("window.held.length > 0");
			assert.equal(await area(), "Greet by name");
			await send();
			await settle(1_000);
			assert.equal((await rowsOf(it_)).length, 0);
			// It does not stay silent, and the words stay in the field.
			await until(`${main}.includes("Cannot tell whether a task can start here: Pi does not answer.")`);
			assert.equal(await area(), "Greet by name");
			await browser.evaluate("window.letGo()");
			await until(`!${main}.includes("Cannot tell whether")`);
			// The models stay too.
			await until(`${textIn('[data-pick="build"]')}.includes("faux-thinking")`);
			await startable();
			await send();
			const key = await opened();
			const run = await it_.view(key);
			assert.equal(run.folder, there);
			await open();
			await byProject(it_);
			await until(`!!document.querySelector('[data-place="${other}"] [data-run="${key}"]')`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("may be none: the run stays on this machine, in Pi's folder", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, pi, until, open } = it_;
		const { openNew, write, startable, click, send, opened } = form(it_);
		try {
			const work = await project("Work");
			const home = folder(it_, "home-of-tasks");
			taskIn({ ...it_, cwd: home });
			await openNew(work);
			await write("Sort the list");
			await piFolder({ ...it_, cwd: home }, work);
			await click("or start without a project");
			await until(`${main}.includes("It works in a folder of its own on this machine. Nothing is pushed.")`);
			await startable();
			assert.equal(await browser.evaluate(`location.pathname`), `/-/project/${pi}`);
			await send();
			const key = await opened();
			await until(`${main}.includes("It is done.")`);
			const [, local, cwd] = await report(it_, key);
			assert.deepEqual([local, cwd], ["local: true", `cwd: ${home}`]);
			await open();
			await byProject(it_);
			await until(`!!document.querySelector('[data-place="${pi}"] [data-run="${key}"]')`);

			// A task in a project never says `local`.
			taskIn(it_);
			await openNew(work);
			await write("Sort it again");
			await startable();
			await send();
			const next = await opened();
			await until(`${main}.includes("It is done.")`);
			assert.equal((await report(it_, next))[1], "local: false");
		} finally {
			await it_.close();
		}
	});

	it("says what to set where Pi has no folder that can take a task", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { project, pi, until, settle, page } = it_;
		try {
			const work = await project("Work");
			const plain = folder(it_, "plain");
			taskIn({ ...it_, cwd: plain }, { worktree: true });
			await page.open(`/-/project/${pi}?app=ugudlado.needsyou.home`);
			await until(
				`${main}.includes("Pi has no start folder. In Pi's settings, set the start folder to a Git repository")`,
			);
			await piFolder({ ...it_, cwd: plain }, work);
			await page.open(`/-/project/${pi}?app=ugudlado.needsyou.home`);
			await until(`${main}.includes("Pi's start folder cannot take a task. In Pi's settings")`);
			await settle(500);
			assert.equal(await it_.browser.evaluate(`!!document.querySelector('${AREA}')`), false);
		} finally {
			await it_.close();
		}
	});
});
