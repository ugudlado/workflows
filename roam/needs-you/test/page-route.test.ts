// The page's own piece of the address: what opens, and what a run of any name keeps.
import assert from "node:assert/strict";
import { it } from "node:test";
import { pageRoute } from "../page-route.ts";

const parsed = (...segments: string[]) => pageRoute.parse(segments);

it("reads every address back as it was written", () => {
	for (const value of [
		"",
		"greet-by-name-1",
		"chat/abc",
		"project/abc",
		"schedules/all",
		"schedules/s12ab34",
		"schedules/s12ab34/change",
	])
		assert.deepEqual(parsed(...pageRoute.format(value)), { value, inner: [] }, value);
});

it("takes a run named chat, project or schedules for a run", () => {
	for (const key of ["chat", "project", "schedules"]) assert.deepEqual(parsed(key), { value: key, inner: [] });
});

it("leaves what follows to the inner view", () => {
	assert.deepEqual(parsed("run-1", "x"), { value: "run-1", inner: ["x"] });
	assert.deepEqual(parsed("schedules", "s1", "other"), { value: "schedules/s1", inner: ["other"] });
	assert.deepEqual(parsed("schedules", "all", "change"), { value: "schedules/all", inner: ["change"] });
});
