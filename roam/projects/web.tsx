// The page facet: the Projects app and Home's tile that opens it.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, homePath, MonitoringIcon } from "@earendil-works/pi-roam/v1/web";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { messages } from "./messages.ts";
import { ProjectsPage } from "./page.tsx";
import { ProjectsApp, projectsPlugin } from "./plugin.ts";

/** Three bars. */
const BARS: PixelGlyph = {
	columns: 7,
	cells: [
		[1, 4, "coral"],
		[1, 5, "coral"],
		[3, 2, "yellow"],
		[3, 3, "yellow"],
		[3, 4, "yellow"],
		[3, 5, "yellow"],
		[5, 1, "cyan"],
		[5, 2, "cyan"],
		[5, 3, "cyan"],
		[5, 4, "cyan"],
		[5, 5, "cyan"],
	],
};

function ProjectsTile({ onTile }: HomeTileProps) {
	useLayoutEffect(() => {
		onTile({ title: "Projects", glyph: BARS, path: homePath([], ProjectsApp) });
	}, [onTile]);
	return null;
}

export default defineFacet((_host, self) => {
	appView(self, { id: ProjectsApp, title: messages.message("app"), icon: MonitoringIcon, component: ProjectsPage });
	homePart(self, { slot: "tile", part: projectsPlugin.id("tile"), component: ProjectsTile });
	self.contribute(Translations, messages.translations);
});
