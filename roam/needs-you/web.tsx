// The page facet: the app, Home's tile and the card of a proposed schedule.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, CalendarMonthIcon, command, InboxIcon, requestForm } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { NeedsYouTile } from "./home-tile.tsx";
import { COMMANDS, PICK } from "./keys.ts";
import { messages } from "./messages.ts";
import { NeedsYou } from "./page.tsx";
import { pageRoute } from "./page-route.ts";
import { NeedsYouApp, needsYouPlugin } from "./plugin.ts";
import { ProposalCard } from "./proposal-card.tsx";
import { Proposal } from "./schedules.ts";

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
	requestForm(self, Proposal, ProposalCard, { icon: CalendarMonthIcon });
	self.contribute(Translations, messages.translations);
});
