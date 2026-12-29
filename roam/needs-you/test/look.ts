// What a picture is checked for, and how it is taken. On every one nothing scrolls sideways, every control has a name, a
// phone's are at least 44 px high, and text stands out from what is behind it by at least 4.5 to 1.
import { join } from "node:path";
import { PHONE, ROOT, WIDE, type World } from "./page.ts";

export const DARK = process.env.NEEDS_YOU_DARK === "1";
export const SHOTS = process.env.NEEDS_YOU_SHOTS ?? join(ROOT, ".tmp", "shots");
export const COLOR = DARK ? "dark" : "light";

/** What is wrong on the page now, in words; run in the page. */
const LOOK = `(() => {
	const wrong = [];
	const root = document.querySelector("main");
	// A dialog stands outside the page's own part.
	const roots = [root, ...document.querySelectorAll('[role="dialog"]')];
	const all = (selector) => roots.flatMap((one) => [...one.querySelectorAll(selector)]);
	for (const one of [document.documentElement, ...all("*")])
		if (one.scrollWidth > one.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(one).overflowX)) wrong.push("it scrolls sideways: " + one.className);
	if (document.documentElement.scrollWidth > innerWidth) wrong.push("the page scrolls sideways");
	const seen = (one) => one.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && one.getBoundingClientRect().width > 1;
	const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
	const rgba = (color) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
	const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
	const behind = (one) => { const layers = []; for (let at = one; at; at = at.parentElement) { const c = rgba(getComputedStyle(at).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] === 1) break; } return layers.reduceRight((under, top) => over(top, under), rgba(getComputedStyle(document.body).getPropertyValue("--semantic-color-background-canvas") || "white")); };
	const light = ([r, g, b]) => { const [x, y, z] = [r, g, b].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
	const phone = innerWidth < 768;
	for (const one of all("button, a[href], input, textarea")) {
		if (!seen(one)) continue;
		const name = one.getAttribute("aria-label") || one.labels?.[0]?.textContent || one.textContent.trim();
		if (!name) wrong.push("no name: " + one.outerHTML.slice(0, 160));
		const { height } = one.getBoundingClientRect();
		// A link inside a sentence is as high as its line.
		const inText = one.matches("a") && getComputedStyle(one).display === "inline";
		if (phone && !inText && height < 43.5) wrong.push(height.toFixed(0) + "px high: " + name);
	}
	for (const words of roots.map((one) => document.createTreeWalker(one, NodeFilter.SHOW_TEXT)))
	while (words.nextNode()) {
		const one = words.currentNode.parentElement;
		if (words.currentNode.data.trim() === "" || !seen(one) || one.closest("[disabled], [aria-disabled=true], svg, [inert]")) continue;
		const { color, opacity } = getComputedStyle(one);
		const back = behind(one);
		const ink = rgba(color); ink[3] *= Number(opacity);
		const [a, b] = [light(over(ink, back)), light(back)].sort((x, y) => y - x);
		const ratio = (a + 0.05) / (b + 0.05);
		if (ratio < 4.5) wrong.push(ratio.toFixed(2) + ":1 " + words.currentNode.data.trim().slice(0, 40));
	}
	return [...new Set(wrong)];
})()`;

const EVERY = { wide: WIDE, phone: PHONE };
/** `NEEDS_YOU_SIZE=wide` or `phone` draws one size, so the two can run side by side. */
export const SIZES = Object.fromEntries(
	Object.entries(EVERY).filter(([size]) => size === (process.env.NEEDS_YOU_SIZE ?? size)),
) as Partial<typeof EVERY>;
export const wrong: string[] = [];

export async function snap({ browser, settle }: World, name: string, size: string) {
	// Past the second that the words of a lock wait.
	await settle(1_300);
	await browser.screenshot(join(SHOTS, `${name}-${size}${DARK ? "-dark" : ""}.png`));
	for (const one of await browser.evaluate<string[]>(LOOK)) wrong.push(`${name}, ${size}: ${one}`);
}
