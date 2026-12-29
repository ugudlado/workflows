// The page facet: the app and Home's tile.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, command, InboxIcon } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { NeedsYouTile } from "./home-tile.tsx";
import { COMMANDS, PICK } from "./keys.ts";
import { messages } from "./messages.ts";
import { NeedsYou } from "./page.tsx";
import { pageRoute } from "./page-route.ts";
import { NeedsYouApp, needsYouPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	appView(self, {
		id: NeedsYouApp,
		title: messages.message("app"),
		icon: InboxIcon,
		component: NeedsYou,
		route: pageRoute,
	});
	for (const one of Object.values(COMMANDS)) command(self, one);
	command(self, PICK);
	homePart(self, { slot: "tile", part: needsYouPlugin.id("tile"), component: NeedsYouTile });
	self.contribute(Translations, messages.translations);
});
