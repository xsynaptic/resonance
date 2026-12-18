import type { PlayerStoreApi, PlayerUrls } from '@xsynaptic/plazmoid-core';
import type { AstroPlayerConfig } from '@xsynaptic/plazmoid-player/astro';

import { readPlayerSettings } from '@xsynaptic/plazmoid-player/astro';

import type { MixQueueItem } from '#lib/collections/mixes/mixes-queue.ts';

import { playerOptions, playerSeekSeconds } from '#components/player/player-options.ts';

const libraryTimeoutMs = 10_000;

type Library = Map<string, MixQueueItem>;

export function configurePlayer(_host: Element, data: unknown): AstroPlayerConfig {
	const { stylesheetUrl } = readPlayerSettings(data);
	const loadLibrary = createLibraryLoader(readLibraryUrl(data));
	let prefetched: Promise<Library | undefined> | undefined;

	return {
		load: async () => {
			prefetched = prefetchLibrary(loadLibrary);

			const [{ bindPlayerStats }, { trackControlPress, trackPlayerEvent }] = await Promise.all([
				import('#components/player/player-stats.ts'),
				import('#components/player/player-analytics.ts'),
			]);

			return {
				onEvent: trackPlayerEvent,
				onPress: trackControlPress,
				onReady: ({ store }) => {
					bindPlayerStats(store);
				},
			};
		},
		player: playerOptions,
		seekSeconds: playerSeekSeconds,
		stylesheetUrl,
		urls: (store) => {
			const refreshQueue = queueRefresher(store);

			void prefetched?.then((library) => {
				if (library) refreshQueue(library);
			});

			return libraryUrls(async () => {
				const library = await loadLibrary();

				refreshQueue(library);

				return library;
			});
		},
	};
}

// A stored Queue catches up on any page, its content-hashed stream and artwork URLs included
function queueRefresher(store: PlayerStoreApi): (library: Library) => void {
	let hasRefreshed = false;

	return (library) => {
		if (hasRefreshed) return;

		hasRefreshed = true;
		store.getState().refreshQueue([...library.values()].map(({ press }) => press));
	};
}

// The stream rides the press row as `sources`, so a press never waits on the Library
function libraryUrls(loadLibrary: () => Promise<Library>): PlayerUrls {
	return {
		detail: async ({ trackId }) => {
			const library = await loadLibrary();

			return library.get(trackId)?.detail;
		},
	};
}

function createLibraryLoader(url: string): () => Promise<Library> {
	let request: Promise<Library> | undefined;

	async function load(): Promise<Library> {
		try {
			return await fetchLibrary(url);
		} catch (error) {
			request = undefined;
			throw error;
		}
	}

	return () => {
		if (!request) request = load();

		return request;
	};
}

async function prefetchLibrary(loadLibrary: () => Promise<Library>): Promise<Library | undefined> {
	try {
		return await loadLibrary();
	} catch {
		return undefined;
	}
}

async function fetchLibrary(url: string): Promise<Library> {
	const response = await fetch(url, { signal: AbortSignal.timeout(libraryTimeoutMs) });
	if (!response.ok) throw new Error(`The Library answered ${String(response.status)}`);

	const entries = (await response.json()) as Array<MixQueueItem>;

	return new Map(entries.map((entry) => [entry.press.trackId, entry]));
}

function readLibraryUrl(data: unknown): string {
	if (typeof data !== 'object' || data === null || !('libraryUrl' in data))
		throw new TypeError("The player host's script has no libraryUrl");
	if (typeof data.libraryUrl !== 'string')
		throw new TypeError(
			"The player host's script sets libraryUrl to something other than a string",
		);

	return data.libraryUrl;
}
