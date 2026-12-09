// @vitest-environment happy-dom
import type { PlaybackMedia, PlaybackOptions } from '@xsynaptic/plazmoid-stats';

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const monitor = vi.hoisted(() => ({
	monitorPlayback: vi.fn((_media: PlaybackMedia, _options: PlaybackOptions) => vi.fn()),
}));

vi.mock('@xsynaptic/plazmoid-stats', () => monitor);

import { statsOptOutStorageKey } from '#components/main/main-storage-keys.ts';
import { bindPlayerStats } from '#components/player/player-stats.ts';

function storeWithElement() {
	let element = document.createElement('audio');
	const listeners = new Set<(state: unknown) => void>();
	const state = {
		currentIndex: 0,
		getMediaElement: () => element,
		queue: [{ trackId: 'a-mix' }],
	};
	const store = {
		getState: () => state,
		subscribe: (listener: (state: unknown) => void) => {
			listeners.add(listener);

			return () => listeners.delete(listener);
		},
	} as unknown as Parameters<typeof bindPlayerStats>[0];

	const handOver = (): HTMLAudioElement => {
		element = document.createElement('audio');
		for (const listener of listeners) listener(state);

		return element;
	};

	return { handOver, store };
}

// A production build is what ships; without this the DEV guard returns first and every assertion passes for the wrong reason
beforeEach(() => {
	vi.stubEnv('DEV', false);
});

afterEach(() => {
	localStorage.clear();
	vi.clearAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

test('a playing element is monitored under the loaded track', () => {
	bindPlayerStats(storeWithElement().store);

	expect(monitor.monitorPlayback).toHaveBeenCalledOnce();
	expect(monitor.monitorPlayback.mock.calls[0]?.[1]?.identify()).toBe('a-mix');
});

test('the deck that takes over playback is monitored, and the one it replaced is let go', () => {
	const { handOver, store } = storeWithElement();

	bindPlayerStats(store);
	const next = handOver();

	expect(monitor.monitorPlayback).toHaveBeenCalledTimes(2);
	expect(monitor.monitorPlayback.mock.calls[0]?.[1]?.signal.aborted).toBe(true);
	expect(monitor.monitorPlayback.mock.calls[1]?.[0]).toBe(next);
	expect(monitor.monitorPlayback.mock.calls[1]?.[1]?.signal.aborted).toBe(false);
});

test('a report goes out whole as the beacon, its duration included for the short-track rule', () => {
	const beacon = vi.fn((_url: string, _body: string): void => undefined);

	vi.stubGlobal('navigator', { sendBeacon: beacon });
	bindPlayerStats(storeWithElement().store);

	const onReport = monitor.monitorPlayback.mock.calls[0]?.[1]?.onReport;

	const report = { durationSeconds: 20, heardSeconds: 19, listenId: 'listen-1', trackId: 'a-mix' };

	onReport?.(report);

	expect(beacon).toHaveBeenCalledOnce();

	const [url, body] = beacon.mock.calls[0] ?? [];

	expect(url).toBe('/api/listen');
	expect(JSON.parse(String(body))).toStrictEqual(report);
});

test('an opted-out browser is never monitored', () => {
	localStorage.setItem(statsOptOutStorageKey, '1');

	bindPlayerStats(storeWithElement().store);

	expect(monitor.monitorPlayback).not.toHaveBeenCalled();
});

test('Do Not Track is never monitored', () => {
	vi.stubGlobal('navigator', { doNotTrack: '1' });

	bindPlayerStats(storeWithElement().store);

	expect(monitor.monitorPlayback).not.toHaveBeenCalled();
});
