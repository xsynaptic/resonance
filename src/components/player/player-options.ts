import type { PlayerIcon, PlayerOptions } from '@xsynaptic/plazmoid-player';

import { defaultIcons } from '@xsynaptic/plazmoid-player/icons';
import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

export const playerSeekSeconds = 15;

const hintedControls = [
	'clearQueue',
	'expand',
	'minimizeQueue',
	'mute',
	'queue',
	'shuffle',
	'unmute',
	'waveformPanel',
	'waveformTheme',
	'zoomIn',
	'zoomOut',
] as const satisfies ReadonlyArray<keyof typeof defaultLabels>;

function seekIcon(arrowPath: string): PlayerIcon {
	return {
		body: `<path d="${arrowPath}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/><text fill="currentColor" font-size="7.5" font-weight="700" text-anchor="middle" x="12" y="14.7">${String(playerSeekSeconds)}</text>`,
		viewBox: [0, 0, 24, 24],
	};
}

export const playerOptions = {
	hints: Object.fromEntries(hintedControls.map((control) => [control, defaultLabels[control]])),
	icons: {
		...defaultIcons,
		seekBack: seekIcon('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5'),
		seekForward: seekIcon('M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5'),
	},
	isQueueFirst: true,
	isScopeEnabled: true,
	labels: defaultLabels,
} satisfies Pick<PlayerOptions, 'hints' | 'icons' | 'isQueueFirst' | 'isScopeEnabled' | 'labels'>;
