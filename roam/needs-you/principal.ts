// The types of Pi Roam that name its principal, taken from functions that use them.

import type { thingServer } from "@earendil-works/pi-roam/v1/server";
import type { chord } from "@earendil-works/pi-roam/v1/worker";

/** The host of a server facet. */
export type ServerHost = Parameters<typeof thingServer>[0];
/** The context of a call in a root of that host. */
export type RootCtx = Parameters<Parameters<typeof chord>[0]>[0];
