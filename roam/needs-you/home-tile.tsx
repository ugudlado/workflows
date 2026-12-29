// Home's tile: it opens the page and says how much "Needs you" lists there, live.

import { homePath } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { useAsking } from "./asking.ts";
import { NeedsYouApp } from "./plugin.ts";
import { useRunsList } from "./thermoloop.ts";
import { countOf } from "./threads.ts";

/** The tile's icon: a tick. */
const TICK: PixelGlyph = {
	columns: 7,
	cells: [
		[6, 1, "cyan"],
		[5, 2, "cyan"],
		[4, 3, "blue"],
		[0, 3, "yellow"],
		[1, 4, "yellow"],
		[2, 5, "coral"],
		[3, 4, "coral"],
	],
};

export function NeedsYouTile({ onTile }: HomeTileProps) {
	const { list } = useRunsList();
	const { asks } = useAsking();
	const count = countOf(list.kind === "ready" ? list.held.data.runs : [], asks);
	const title = count === 0 ? "Work" : `Work · ${count} waiting`;
	useLayoutEffect(() => {
		onTile({ title, glyph: TICK, path: homePath([], NeedsYouApp) });
	}, [onTile, title]);
	return null;
}
