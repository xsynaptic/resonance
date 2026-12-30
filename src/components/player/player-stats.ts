import type { PlayerStoreApi } from '@xsynaptic/plazmoid-core';
import type { PlaybackReport } from '@xsynaptic/plazmoid-stats';

import { loadedTrack, observeMediaElement } from '@xsynaptic/plazmoid-core';
import { monitorPlayback } from '@xsynaptic/plazmoid-stats';

import { isOptedOut } from '#components/player/player-opt-out.ts';

// The Worker opens a Listen on the same threshold, so nothing shorter is worth a request
const minimumSeconds = 30;

export function bindPlayerStats(store: PlayerStoreApi): void {
	if (import.meta.env.DEV || navigator.doNotTrack === '1' || isOptedOut()) return;

	observeMediaElement(
		store,
		(element, signal) => {
			monitorPlayback(element, {
				identify: () => loadedTrack(store.getState())?.trackId,
				minimumSeconds,
				onReport,
				signal,
			});
		},
		new AbortController().signal,
	);
}

// A lost first report can store the Listen short, because the Worker caps the first one it receives at 360 seconds
function onReport(report: PlaybackReport): void {
	navigator.sendBeacon('/api/listen', JSON.stringify(report));
}
