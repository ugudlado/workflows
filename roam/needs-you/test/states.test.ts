// What the page says when there is nothing to decide, and what it shows around a decision. A full page: the states come
// from the server (who asks, which plugins run), and the page's own start, Home and a phone's width belong to them.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type OpenPageOptions, person } from "@earendil-works/pi-roam/v1/testing";
import { gate, memoryGate, type Patch, PHONE, type World, world } from "./page.ts";
import { approvalQuestion } from "./texts.ts";

const APPROVAL = [["approve-plan", approvalQuestion("## In short\n\nSay hello.", "Sound.")]] as const;
const MISFITS: readonly Patch[] = [
	["extensions/roam/contract.ts", "question: opt(int()),", "question: opt(str()),"],
	["extensions/roam/server/run-list.ts", "question: view.question.id", "question: String(view.question.id)"],
];
const AWAY: Patch = [
	"extensions/roam/server.ts",
	"show: (input, ctx) => readIn(",
	'show: (input, ctx) => process.env.NEEDS_YOU_AWAY ? Promise.reject(new Error("away")) : readIn(',
];

/** One that waits for its machine; a conversation that is not there yet, or that is none. */
const STEPS: readonly Patch[] = [
	[
		"extensions/roam/server.ts",
		"show: (input, ctx) => readIn(input.key, (runs, root) => runs.show(input, root), ctx),",
		`show: (input, ctx) => readIn(input.key, (runs, root) => runs.show(input, root), ctx).then((got) => {
			const how = process.env["NEEDS_YOU_" + input.key];
			if (how === undefined) return got;
			return { ...got, steps: got.steps.map(({ conversation, ...step }) => how === "none" || conversation === undefined ? step : { ...step, conversation: how }) };
		}),`,
	],
	[
		"extensions/roam/server/run-list.ts",
		"...(waitsFor === undefined ? {} : { waitsFor }),",
		'...(key === "away" ? { waitsFor: "mac-mini" } : waitsFor === undefined ? {} : { waitsFor }),',
	],
];

/** Someone who is not the owner of the Pi. */
const admin: OpenPageOptions["as"] = async (server, context) => {
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	return person(server, { name: "Vera", in: [pi], role: "admin" }, context);
};

/** In New thread, a task says why it cannot start, and takes no words; a chat can still be written. */
async function saysWhyNoTask({ browser, pi, page, until }: World, why: string) {
	await page.open(`/-/project/${pi}?app=ugudlado.needsyou.home`);
	const main = "document.querySelector(\"[aria-label='New thread: No project']\")";
	await until(`${main}?.textContent.includes(${JSON.stringify(why)})`);
	assert.equal(await browser.evaluate(`!!${main}.querySelector("form")`), false);
	await browser.evaluate(
		`[...${main}.querySelectorAll("button")].find((one) => one.textContent.startsWith("Chat")).click()`,
	);
	await until(`!!${main}.querySelector('[data-composer-field]')`);
}

describe("the states of the page", () => {
	it("says in words: loading, no project yet, and a read that failed", { timeout: 110_000 }, async () => {
		const it_ = await world({ patches: [AWAY], allowWarnings: "a read fails on purpose" });
		const { browser, ask, open, seen } = it_;
		try {
			await browser.evaluate('sessionStorage.setItem("hold", "thermoloop")');
			await open();
			await browser.wait("window.held.length > 0 && document.querySelector('[aria-label=Loading]')");
			await browser.evaluate('sessionStorage.removeItem("hold"); window.letGo()');
			await seen("No project yet");

			process.env.NEEDS_YOU_AWAY = "1";
			await ask("one", "Greet by name", APPROVAL).catch(() => {});
			await open("one");
			await seen("Could not read this run. Its machine may be away.");
			assert.equal(await browser.evaluate("document.querySelector('[data-choice]')"), null);
			delete process.env.NEEDS_YOU_AWAY;
			await browser.evaluate(
				"[...document.querySelectorAll('button')].find((one) => one.textContent === 'Try again').click()",
			);
			await seen("Say hello.");
			await browser.wait('document.querySelector("[data-choice=approve]:not([disabled])")');
		} finally {
			delete process.env.NEEDS_YOU_AWAY;
			await it_.close();
		}
	});

	it("says in words what stands between a run and its step", { timeout: 110_000 }, async () => {
		const it_ = await world({ patches: STEPS, allowWarnings: "a conversation that is none" });
		const { browser, start, pass, open, until } = it_;
		const says = (words: string) =>
			until(`document.querySelector("main")?.textContent.includes(${JSON.stringify(words)})`);
		const agent = (name: string) => ['phase("build");', 'await agent("Build it.");', gate(name)];
		try {
			await start("away", "Add dark mode", ['phase("build");', gate("away")]);
			await start("noconv", "Count words", agent("noconv"));
			await start("nope", "Sort the list", agent("nope"));
			await open("away");
			await says("Waits for mac-mini.");
			process.env.NEEDS_YOU_noconv = "none";
			await open("noconv");
			await says("The agent has not started its conversation yet.");
			process.env.NEEDS_YOU_nope = "999999";
			await open("nope");
			await says("This conversation isn't here.");
			await open("never");
			await says("This run is gone.");

			// A workflow that never names a step: what runs shows all the same.
			await start("bare", `Check ${"every link of the documentation, ".repeat(8)}`, [gate("bare")], "links");
			await open("bare");
			await says("[ ! -f bare ]");
			await until('document.querySelector("[data-run=bare]").textContent.includes("Working")');
			assert.equal(
				await browser.evaluate('document.querySelector("main").textContent.includes("Setting up")'),
				false,
			);
			// Its long title takes two lines of the list.
			const height = await browser.evaluate<number>(
				"document.querySelector('[data-run=bare]').getBoundingClientRect().height",
			);
			assert.ok(height < 100, `${height} px`);

			await browser.evaluate(`sessionStorage.setItem("hold", '"wait":1')`);
			await open("away");
			await says("Reading the run…");
			await browser.evaluate('sessionStorage.removeItem("hold")');
		} finally {
			delete process.env.NEEDS_YOU_noconv;
			delete process.env.NEEDS_YOU_nope;
			for (const name of ["away", "noconv", "nope", "bare"]) pass(name);
			await it_.close();
		}
	});

	it("tells a task that waits for memory from one that works, until it works", { timeout: 110_000 }, async () => {
		const it_ = await world();
		const { browser, start, pass, open, until } = it_;
		const row = 'document.querySelector("[data-group=working] [data-run=low]")';
		const step = (is: string) => until(`document.querySelector('[data-step="review"][data-state="${is}"]')`);
		try {
			await start("low", "Greet by name", [
				'phase("build");',
				'await sh(["true"]);',
				'phase("review");',
				memoryGate("review", "memory"),
				gate("rest"),
			]);
			await open("low");
			await step("paused");
			await until(`${row}?.textContent.includes("Review · waits for free memory")`);
			assert.deepEqual(
				await browser.evaluate(
					`[document.querySelector('[data-step="review"]').ariaLabel.split(", ")[1], document.querySelector("[data-pause]").textContent, document.querySelector("[data-view]").textContent.includes("MemAvailable"), document.querySelectorAll("[data-step]").length]`,
				),
				[
					"waits for free memory",
					"Waits for free memory. The agents' machine had 900 MB when the wait began, and this step starts with 2100 MB. It looks again every minute, and asks you after half an hour.",
					false,
					3,
				],
			);
			pass("memory");
			await step("working");
			await until(`${row}?.textContent.includes("Review · 6 of 7")`);
			assert.equal(await browser.evaluate('document.querySelector("[data-pause]")'), null);
			assert.deepEqual(browser.errors, []);
		} finally {
			for (const name of ["memory", "rest"]) pass(name);
			await it_.close();
		}
	});

	it("says that only the owner can decide", { timeout: 110_000 }, async () => {
		const it_ = await world({ as: admin });
		try {
			await it_.open();
			await it_.seen("Only the owner of this Pi can see the runs and decide here.");
			await saysWhyNoTask(it_, "Only the owner of this Pi can see the runs and decide here.");
			assert.deepEqual(it_.browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it(
		"shows the other projects and the waiting task when one project's chats are never read",
		{ timeout: 110_000 },
		async () => {
			const it_ = await world();
			const { browser, project, chat, ask, open, until } = it_;
			try {
				const work = await project("Work");
				const stuck = await project("Stuck");
				const talk = await chat(work, "Still read");
				await ask("one", "Greet by name", APPROVAL, { place: work });
				// The read of this project's chats is never sent.
				await browser.evaluate(`sessionStorage.setItem("hold", "${stuck}")`);
				await open();
				await until("window.held.length > 0");
				await until(`!!document.querySelector('[data-chat="${talk}"]')`);
				await until(`location.pathname.endsWith("/-/one")`);
				await until(
					`document.querySelector("main").textContent.includes("Some projects or chats cannot be read now.")`,
				);
			} finally {
				await browser.evaluate('sessionStorage.removeItem("hold")');
				await it_.close();
			}
		},
	);

	it("moves with the keys beside a run that cannot be read", { timeout: 110_000 }, async () => {
		const it_ = await world({ without: true });
		const { project, chat, page, until, press } = it_;
		try {
			const talk = await chat(await project("Work"), "Only chat", undefined);
			await page.open("/-/nokey?app=ugudlado.needsyou.home");
			await until(`!!document.querySelector('[data-chat="${talk}"]')`);
			await press("j", "KeyJ");
			await until(`location.pathname.endsWith("/-/chat/${talk}")`);
		} finally {
			await it_.close();
		}
	});

	it("says that Thermoloop is not there", { timeout: 110_000 }, async () => {
		const it_ = await world({ without: true });
		try {
			await it_.open();
			await it_.seen("Thermoloop is not installed, or it is turned off.");
			await saysWhyNoTask(it_, "Thermoloop is not installed, or it is turned off.");
			assert.deepEqual(it_.browser.errors, []);
		} finally {
			await it_.close();
		}
	});

	it("says that a Thermoloop whose data does not fit cannot be read", { timeout: 110_000 }, async () => {
		const it_ = await world({ patches: MISFITS, allowWarnings: "the contract does not fit on purpose" });
		try {
			await it_.open();
			await it_.seen("Thermoloop's runs cannot be read. Its version may not fit this page");
		} finally {
			await it_.close();
		}
	});

	it(
		"draws an agent's text as Markdown only, opens the run in Runs, and counts on Home",
		{ timeout: 110_000 },
		async () => {
			const it_ = await world();
			const { browser, ask, open, seen, press } = it_;
			try {
				const plan =
					'## Tasks\n\n<img src="x" onerror="window.pwned=1"><script>window.pwned=1</script>\n\n![a picture](https://example.invalid/x.png)\n\nThe **end**.';
				await ask("one", "Greet by name", [["approve-plan", approvalQuestion(plan, "Sound.")]]);
				await ask("two", "Count words", APPROVAL);
				await open();
				await seen("The end.");
				assert.equal(await browser.evaluate('document.querySelector("[data-document] strong").textContent'), "end");
				assert.equal(await browser.evaluate("document.querySelector('[data-document] :is(img, script)')"), null);
				assert.equal(await browser.evaluate("window.pwned"), undefined);

				// J and K move, Esc drops a pick.
				await press("j", "KeyJ");
				await browser.wait('document.querySelector("[data-run=two][aria-current]")');
				await press("k", "KeyK");
				await browser.wait('document.querySelector("[data-run=one][aria-current]")');
				await browser.wait("document.querySelector('[data-choice=approve]:not([disabled])')");
				await press("2", "Digit2");
				// In the reason field the first Esc only leaves the field.
				await browser.wait('document.activeElement?.matches("[data-reason]")');
				await press("Escape");
				await browser.wait('!document.activeElement?.matches("[data-reason]")');
				await press("Escape");
				await browser.wait("!document.querySelector('[data-confirm]')");

				await browser.click('a[href$="/-/one?app=pi.coding.app"]');
				await browser.wait(
					'location.search.includes("app=pi.coding.app") && !document.querySelector("[data-run]")',
				);
				await seen("Greet by name", "body");

				await it_.page.open("/");
				await seen("Work · 2 waiting", "body");
				await it_.elsewhere("two", "yes");
				await seen("Work · 1 waiting", "body");
			} finally {
				await it_.close();
			}
		},
	);

	it(
		"takes turns on a phone: the list, then the run, and the next after an answer",
		{ timeout: 110_000 },
		async () => {
			const it_ = await world({ viewport: PHONE });
			const { browser, ask, open, seen, decide } = it_;
			try {
				const long = "Greet by name, and say what a missing, an empty and a very long name answer. ".repeat(3);
				await ask("one", long, APPROVAL);
				await ask("two", "Count words", APPROVAL);
				await open();
				await browser.wait('document.querySelector("[data-run=two]")');
				assert.equal(await browser.evaluate("document.querySelector('[data-document]')"), null);
				await browser.click(it_.run("one"));
				await seen("Say hello.");
				assert.equal(await browser.evaluate("document.querySelector('[data-run]')"), null);
				// A long title leaves the room to the plan.
				const head = await browser.evaluate<number>("document.querySelector('h2').getBoundingClientRect().height");
				assert.ok(head <= 72, `${head} px`);
				const link = await browser.evaluate<{ words: string; width: number; height: number }>(
					`(() => { const it = document.querySelector("header a[href*=coding]"); const { width, height } = it.getBoundingClientRect(); return { words: it.textContent, width, height }; })()`,
				);
				assert.equal(link.words, "Open in Runs");
				assert.ok(link.width >= 44 && link.height >= 44, `${link.width} x ${link.height}`);
				await browser.click('[aria-label="Back to the list"]');
				await browser.wait('document.querySelector("[data-run=two]")');
				await browser.click(it_.run("one"));
				await browser.wait('document.querySelector("[data-choice=approve]:not([disabled])")');
				await decide("approve");
				await seen("Count words");
				await browser.wait('location.pathname.endsWith("/-/two")');
				await browser.wait('document.querySelector("[data-choice=approve]:not([disabled])")');
				await decide("approve");
				// The last one: the page stays on it and follows it to its end.
				await browser.wait('document.querySelector("[data-result]")');
				assert.equal(await browser.evaluate('location.pathname.endsWith("/-/two")'), true);
				await browser.click('[aria-label="Back to the list"]');
				await browser.wait('document.querySelectorAll("[data-group=rest] [data-run]").length === 2');
				assert.deepEqual(browser.errors, []);
			} finally {
				await it_.close();
			}
		},
	);
});
