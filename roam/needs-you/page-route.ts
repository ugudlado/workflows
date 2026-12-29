// The page's own piece of the address: the open thread or page. Back and a copied link show the same.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/**
 * A run's key, `chat/<session>`, `project/<id>`, `schedules/all`, `schedules/<id>` or `schedules/<id>/change`;
 * "": none.
 */
export type PageRoute = string;

/**
 * One piece is always a run's key, which never holds a slash: also a run named `chat`, `project` or `schedules`. So the
 * list of schedules is `schedules/all`; no schedule's id is `all`.
 */
export const pageRoute: RouteShape<PageRoute> = {
	parse: ([first, ...rest]) => {
		if ((first !== "chat" && first !== "project" && first !== "schedules") || rest[0] === undefined)
			return { value: first ?? "", inner: rest };
		const pieces = first === "schedules" && rest[0] !== "all" && rest[1] === "change" ? 2 : 1;
		return { value: [first, ...rest.slice(0, pieces)].join("/"), inner: rest.slice(pieces) };
	},
	format: (value) => (value === "" ? [] : value.split("/")),
};
