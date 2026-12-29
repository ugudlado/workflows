// The page's own piece of the address: the open thread or project. Back and a copied link show the same.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** A run's key, `chat/<session>` or `project/<id>`; "": none. */
export type PageRoute = string;

/** One piece is always a run's key, which never holds a slash: also a run named `chat` or `project`. */
export const pageRoute: RouteShape<PageRoute> = {
	parse: ([first, ...rest]) =>
		(first === "chat" || first === "project") && rest[0] !== undefined
			? { value: `${first}/${rest[0]}`, inner: rest.slice(1) }
			: { value: first ?? "", inner: rest },
	format: (value) => (value === "" ? [] : value.split("/")),
};
