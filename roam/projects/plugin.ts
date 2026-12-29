import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const projectsPlugin = plugin("ugudlado.projects");
export const ProjectsApp = projectsPlugin.app("board");
/** The route the page reads the board from. */
export const BOARD_PATH = "/x/ugudlado.projects/board";
