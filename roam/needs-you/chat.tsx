// A chat: Pi Roam's own frame of the session, whole. Only the way back on a phone is ours.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import styles from "./page.module.css";

export function ChatPane(props: {
	readonly session: string;
	readonly title: string;
	readonly narrow: boolean;
	readonly onBack: () => void;
}) {
	const { session, title, narrow, onBack } = props;
	return (
		<section aria-label={`Chat: ${title}`} className={styles.detail}>
			{narrow && (
				<div className={styles.back}>
					<IconButton aria-label="Back to the list" hierarchy="tertiary" onClick={onBack}>
						<ArrowBackIcon />
					</IconButton>
				</div>
			)}
			<div className={styles.frame}>
				<SessionFrame session={session as SessionId} />
			</div>
		</section>
	);
}
