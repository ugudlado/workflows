// Pictures of the schedules: New thread on a schedule (each kind of when), all of them (none, some, one that stopped),
// one, its delete question and its change form, wide and on a phone, each checked (look.ts). The dark theme:
// shots-schedules-dark.ts.
import assert from "node:assert/strict";
import { it } from "node:test";
import { COLOR, SIZES, snap, wrong } from "./look.ts";
import { WIDE, type World, world } from "./page.ts";
import { form, KNOWS_FAUX, STANDARD_ON_FAUX, taskIn } from "./task-world.ts";
import { has, textOf } from "./threads-world.ts";

const PAGE = '[aria-label="Schedules"]';
const AREA = '[aria-label="What to do"]';
const SUBMIT = 'form[aria-label="Schedule"] button[type="submit"]';

async function draw(it_: World) {
	const { browser, project, open, until, settle } = it_;
	const { click } = form(it_);
	const press = (words: string, within = "main") => click(words, within);
	const choose = async (label: string, option: string) => {
		await browser.click(`[aria-label="${label}"]`);
		const item = `[...document.querySelectorAll("[role=option]")].find((one) => one.innerText === ${JSON.stringify(option)})`;
		await until(`!!${item}`);
		await settle(300);
		await browser.evaluate(`${item}.click()`);
		await until(`document.querySelector('[aria-label="${label}"]').getAttribute("aria-expanded") !== "true"`);
	};
	const newOne = async (place: string, kind: "Task" | "Chat", text: string) => {
		await open(`project/${place}`);
		await until(`!!document.querySelector('[aria-label="Kind of thread"]')`);
		if (kind === "Chat") await press("Chat");
		await until(`[...document.querySelectorAll("main button")].some((one) => one.textContent === "On a schedule")`);
		await press("On a schedule");
		await until(`!!document.querySelector('${AREA}')`);
		await browser.type(AREA, text);
		await until(textOf("[data-next]", "Next: "));
	};
	const submit = async () => {
		await until(`document.querySelector('${SUBMIT}')?.disabled === false`);
		await browser.evaluate(`document.querySelector('${SUBMIT}').click(), 1`);
		await until(`location.pathname.startsWith("/-/schedules/s")`);
		return (await browser.evaluate<string>("location.pathname")).split("/")[3]!;
	};
	const runNow = async (schedule: string, done: string) => {
		await open(`schedules/${schedule}`);
		await until(
			`[...document.querySelectorAll("main button")].some((one) => one.textContent === "Run now" && !one.disabled)`,
		);
		await press("Run now");
		await until(textOf("[data-start]", done), 40_000);
	};

	const toEnd = () => browser.evaluate(`document.querySelector("form").scrollIntoView({ block: "end" }), 1`);
	const work = await project("cyrus-sandbox-app");
	await project("kittu");

	for (const [size, viewport] of Object.entries(SIZES)) {
		await browser.size(viewport);
		await open("schedules/all");
		await until(textOf(PAGE, "No schedules yet."));
		await snap(it_, "schedules-empty", size);
		await newOne(work, "Task", "Find the slowest test and make it faster without testing less.");
		await snap(it_, "new-scheduled-task", size);
		await toEnd();
		await snap(it_, "new-scheduled-task-end", size);
		await choose("How often", "Once");
		await until(textOf("[data-next]", "Next: "));
		await snap(it_, "new-scheduled-once", size);
		await choose("How often", "Every few hours");
		await until(textOf("[data-next]", "Next: "));
		await snap(it_, "new-scheduled-hours", size);
		await newOne(work, "Chat", "Check the dependencies of this project and say what is out of date.");
		await snap(it_, "new-scheduled-chat", size);
	}

	await browser.size(WIDE);
	// Tasks are run: a chat's start needs a model that a test server's project does not offer by itself.
	await newOne(
		work,
		"Task",
		"Check the dependencies of this project and say what is out of date, the most urgent first.",
	);
	const deps = await submit();
	await runNow(deps, "Done");
	await newOne(work, "Task", "Say how full this machine's disk is, and fail.");
	const broke = await submit();
	for (let times = 0; times < 3; times++) await runNow(broke, "Failed");
	await newOne(work, "Task", "Find the slowest test and make it faster without testing less.");
	const slow = await submit();
	await newOne(work, "Chat", "Say what changed in this project since yesterday.");
	await submit();

	for (const [size, viewport] of Object.entries(SIZES)) {
		await browser.size(viewport);
		await open("schedules/all");
		await until(textOf(PAGE, "Stopped by itself"));
		await snap(it_, "schedules-all", size);
		await open();
		await until(textOf("[data-schedules]", "1 stopped"));
		await snap(it_, "schedules-row", size);
		await open(`schedules/${deps}`);
		await until(has(`${PAGE} [data-thread]`));
		await snap(it_, "schedule-one", size);
		await open(`schedules/${broke}`);
		await until(textOf(PAGE, "Stopped by itself"));
		await snap(it_, "schedule-stopped", size);
		await open(`schedules/${slow}`);
		await until(textOf(PAGE, "Not started yet"));
		await press("Delete");
		await until(`document.querySelector('[role="dialog"]')?.textContent.includes("Its threads stay.")`);
		await snap(it_, "schedule-delete", size);
		await open(`schedules/${slow}/change`);
		await until(`!!document.querySelector('${AREA}')`);
		await until(textOf("[data-next]", "Next: "));
		await snap(it_, "schedule-change", size);
		await toEnd();
		await snap(it_, "schedule-change-end", size);
	}
}

it(`draws the schedules (${COLOR})`, { timeout: 500_000 }, async () => {
	const it_ = await world({ colorScheme: COLOR, product: [KNOWS_FAUX, STANDARD_ON_FAUX] });
	try {
		taskIn(it_);
		await draw(it_);
		assert.deepEqual(wrong, [], `${wrong.length} things to fix:\n${wrong.join("\n")}`);
		assert.deepEqual(it_.browser.errors, []);
	} finally {
		await it_.close();
	}
});
