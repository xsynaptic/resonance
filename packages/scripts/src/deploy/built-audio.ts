import { UserError } from '@xsynaptic/astro-scripts';
import fs from 'node:fs/promises';
import path from 'node:path';

import type { AudioDirectories } from '#audio/audio-paths.ts';

import { isPathPresent } from '#shared/utils.ts';

const audioUrlPattern = /\/(?<kind>stream|waveform)\/(?<name>[^"\\]+)/gu;

export async function assertBuiltAudioPresent(
	distPath: string,
	{ streamsPath, waveformsPath }: AudioDirectories,
): Promise<void> {
	const libraryPath = path.join(distPath, 'api/player/library.json');

	if (!(await isPathPresent(libraryPath))) {
		throw new UserError(`No built site at ${distPath}; run \`pnpm build\`, or omit --skip-build`);
	}

	const library = await fs.readFile(libraryPath, 'utf8');
	const files = [...library.matchAll(audioUrlPattern)].map(({ groups }) =>
		path.join(
			groups?.kind === 'stream' ? streamsPath : waveformsPath,
			decodeURIComponent(groups?.name ?? ''),
		),
	);

	if (files.length === 0) {
		throw new UserError('The built site has no audio; check that mix-audio.json is readable');
	}

	const missing: Array<string> = [];

	for (const file of files) {
		if (!(await isPathPresent(file))) missing.push(path.basename(file));
	}

	if (missing.length > 0) {
		throw new UserError(
			`The built site names ${String(missing.length)} audio file(s) that no longer exist; build it again`,
			{ detail: missing.join('\n') },
		);
	}
}
