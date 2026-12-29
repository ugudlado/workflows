// Schedules on the page (DESIGN.md, criteria 1 to 3, 8 and 12): made in New thread, listed, opened by their address,
// changed, switched and deleted. A full page on a real server.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type OpenPageOptions, person } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "./page.ts";
import { form, KNOWS_FAUX, STANDARD_ON_FAUX, taskIn, textIn } from "./task-world.ts";
import { has, textOf } from "./threads-world.ts";

const admin: OpenPageOptions["as"] = async (server, context) => {
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	return person(server, { name: "Vera", in: [pi], role: "admin" }, context);
};
const FAUX = { product: [KNOWS_FAUX, STANDARD_ON_FAUX] };
const main = textIn("main");
const PAGE = '[aria-label="Schedules"]';
const AREA = '[aria-label="What to do"]';
const SUBMIT = 'form[aria-label="Schedule"] button[type="submit"]';
const HOW_OFTEN = '[aria-label="How often"]';
const SWITCH = '[role="switch"]';

function page(it_: World) {
	const { browser, until, settle } = it_;
	const { click } = form(it_);
	const press = (words: string, within = "main") => click(words, within);
	const later = async () => {
		await until(`[...document.querySelectorAll("main button")].some((one) => one.textContent === "On a schedule")`);
		await press("On a schedule");
		await until(`!!document.querySelector('${AREA}')`);
	};
	/** Picks in a list of Elanor's. */
	const choose = async (label: string, option: string) => {
		await browser.click(label);
		const item = `[...document.querySelectorAll("[role=option]")].find((one) => one.innerText === ${JSON.stringify(option)})`;
		await until(`!!${item}`);
		await settle(300);
		await browser.evaluate(`${item}.click()`);
		await until(`document.querySelector(${JSON.stringify(label)}).getAttribute("aria-expanded") !== "true"`);
	};
	/** Sets a field of the browser's own, as React hears it. */
	const set = (label: string, value: string) =>
		browser.evaluate(`(() => {
			const one = document.querySelector('[aria-label="${label}"]');
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(one, ${JSON.stringify(value)});
			one.dispatchEvent(new Event("input", { bubbles: true }));
		})(), 1`);
	const submittable = () => until(`document.querySelector('${SUBMIT}')?.disabled === false`);
	const submit = () => browser.evaluate(`document.querySelector('${SUBMIT}').click(), 1`);
	const id = async () => {
		await until(`location.pathname.startsWith("/-/schedules/s")`);
		return (await browser.evaluate<string>("location.pathname")).split("/")[3]!;
	};
	const rows = () => browser.evaluate<number>(`document.querySelectorAll("[data-schedule]").length`);
	return { press, later, choose, set, submittable, submit, id, rows };
}

describe("schedules on the page", () => {
	it("makes one for a chat with one press of two, and keeps it", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, open, until, settle } = it_;
		const { openNew } = form(it_);
		const it2 = page(it_);
		try {
			const work = await project("Work");
			await open();
			await until(has("[data-schedules]"));
			await browser.click("[data-schedules]");
			await until(textOf(PAGE, "No schedules yet."));

			await openNew(work);
			await it2.later();
			await browser.type(AREA, "Check the dependencies.");
			await until(textOf("[data-next]", "Next: "));
			// A past time is refused in words.
			await it2.choose(HOW_OFTEN, "Once");
			await it2.set("Date", "2020-01-01");
			await until(textOf("[data-next]", "This time is past. Pick a later one."));
			await it2.submittable();
			await it2.submit();
			await until(`${main}.includes("Not scheduled. This time is past. Pick a later one.")`);
			await it2.choose(HOW_OFTEN, "Every few hours");
			await until(textOf("[data-next]", "Next: "));

			await it2.submittable();
			await browser.evaluate(
				`(() => { const it = document.querySelector('${SUBMIT}'); it.click(); it.click(); })()`,
			);
			const made = await it2.id();
			await until(textOf(PAGE, "Every 6 hours"));
			await until(textOf(PAGE, "Not started yet"));
			await settle(1_000);
			// What was written is gone from New thread.
			await browser.click("[data-schedules]");
			await it2.press("New schedule");
			await it2.later();
			assert.equal(await browser.evaluate(`document.querySelector('${AREA}').value`), "");
			await open("schedules/all");
			await until(has("[data-schedule]"));
			assert.equal(await it2.rows(), 1);
			await until(textOf("[data-schedule]", "Check the dependencies"));
			await until(textOf("[data-schedules]", "Next "));

			// By its address, after a load anew.
			await open(`schedules/${made}`);
			await until(textOf(PAGE, "Check the dependencies."));
			// What was written is gone from New thread.
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("changes, switches and deletes one, and keeps what New thread holds", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, open, until, settle } = it_;
		const it2 = page(it_);
		try {
			const work = await project("Work");
			taskIn(it_);
			await open(`project/${work}`);
			await it2.later();
			await browser.type(AREA, "Fix the slowest test.");
			await it2.submittable();
			await it2.submit();
			const made = await it2.id();
			await until(textOf(PAGE, "Task · Work"));
			await until(textOf(PAGE, "Weekdays at 09:00"));

			// Something else is being written in New thread, then the change form is visited.
			await browser.click("[data-schedules]");
			await it2.press("New schedule");
			await until(`!!document.querySelector('${AREA}')`);
			await browser.type(AREA, "Not finished yet");
			await browser.click("[data-schedules]");
			await until(has("[data-schedule]"));
			await browser.evaluate(`document.querySelector("[data-schedule] button").click(), 1`);
			await until(textOf(PAGE, "Fix the slowest test."));
			await it2.press("Change");
			await until(textOf(PAGE, "Change schedule"));
			await until(`document.querySelector('${AREA}')?.value === "Fix the slowest test."`);
			await browser.type(AREA, " And keep the tests.");
			// Something else is read in between: what was written is still there.
			await browser.click("[data-schedules]");
			await until(has("[data-schedule]"));
			await browser.evaluate(`document.querySelector("[data-schedule] button").click(), 1`);
			await until(textOf(PAGE, "Last starts"));
			await it2.press("Change");
			await until(`document.querySelector('${AREA}')?.value === "Fix the slowest test. And keep the tests."`);
			await it2.choose(HOW_OFTEN, "Every few hours");
			await it2.submittable();
			await it2.submit();
			await until(textOf(PAGE, "Every 6 hours"));
			await until(textOf(PAGE, "Fix the slowest test. And keep the tests."));
			await browser.click("[data-schedules]");
			await it2.press("New schedule");
			await until(`document.querySelector('${AREA}')?.value === "Not finished yet"`);

			await open(`schedules/${made}`);
			await until(has(SWITCH));
			await browser.click(SWITCH);
			await until(`${main}.includes("Off")`);
			await until(`document.querySelector('${SWITCH}').getAttribute("aria-checked") === "false"`);
			await browser.click(SWITCH);
			await until(`document.querySelector('${SWITCH}').getAttribute("aria-checked") === "true"`);

			await it2.press("Delete");
			await until(`document.querySelector('[role="dialog"]')?.textContent.includes("Its threads stay.")`);
			await it2.press("Keep", '[role="dialog"]');
			await until(`!document.querySelector('[role="dialog"]')`);
			await it2.press("Delete");
			await until(`!!document.querySelector('[role="dialog"]')`);
			await settle(300);
			await it2.press("Delete", '[role="dialog"]');
			await until(textOf(PAGE, "No schedules yet."));
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("runs one now, and shows its thread as scheduled", { timeout: 110_000 }, async () => {
		const it_ = await world(FAUX);
		const { browser, project, open, until } = it_;
		const it2 = page(it_);
		try {
			const work = await project("Work");
			taskIn(it_);
			await open(`project/${work}`);
			await it2.later();
			await browser.type(AREA, "Greet by name");
			await it2.submittable();
			await it2.submit();
			await it2.id();
			await it2.press("Run now");
			await until(has(`${PAGE} [data-thread]`), 40_000);
			await until(textOf("[data-start]", "Done"), 40_000);
			const thread = await browser.evaluate<string>(
				`document.querySelector('${PAGE} [data-thread]').dataset.thread`,
			);
			await until(textOf(`[data-run="${thread}"]`, "Task · Scheduled"));
			await browser.click(`${PAGE} [data-thread]`);
			await until(`location.pathname === "/-/${thread}"`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("shows an Admin no row, and says why at its address", { timeout: 110_000 }, async () => {
		const it_ = await world({ as: admin });
		const { open, until, browser } = it_;
		try {
			await open("schedules/all");
			await until(textOf(PAGE, "Only an owner of this Pi can schedule work."));
			assert.equal(await browser.evaluate(has("[data-schedules]")), null);
			assert.deepEqual(browser.errors, []);
		} finally {
			await it_.close();
		}
	});
});
