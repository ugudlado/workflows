// The route the page reads: for a signed-in person only. The tokens never leave the server.

import { type Ctx, contribute, defineFacet, type JsonValue, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { callerKey, Http, type HttpRequest, type HttpResponse, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { boardCache } from "./cache.ts";
import { BOARD_PATH, projectsPlugin } from "./plugin.ts";
import { readSettings } from "./settings.ts";

const board = boardCache(
	(url, init) => fetch(url, init),
	() => readSettings(),
);

/** The board names private repositories: an owner of the Pi only, not someone invited to it. */
async function isOwner(ctx: Ctx): Promise<boolean> {
	if (ctx.principal?.kind !== "person") return false;
	const access = await ctx.get(OwnerAccess, { callerKey: callerKey((ctx as Ctx<PiRoamPrincipal>).principal!) });
	const owner = await access.owner.watch(ctx);
	const is = owner.value === true;
	await owner.stop();
	return is;
}

async function boardRoute(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	if (!(await isOwner(ctx))) return { kind: "error", status: 403 };
	const answer = await board(request.query.get("fresh") === "1");
	const value = answer === "no token" ? { setup: true } : answer;
	return { kind: "json", headers: { "Cache-Control": "no-store" }, value: value as unknown as JsonValue };
}

export default defineFacet((host) => {
	contribute(host, projectsPlugin.id("routes"), (s) => {
		s.contribute(Http, { routes: { [`GET ${BOARD_PATH}`]: { handler: boardRoute } } });
	});
});
