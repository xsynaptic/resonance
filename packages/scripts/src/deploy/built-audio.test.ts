import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { assertBuiltAudioPresent } from '#deploy/built-audio.ts';

let root: string;

beforeEach(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), 'built-audio-'));
});

afterEach(async () => {
	await fs.rm(root, { force: true, recursive: true });
});

test('a build naming a file that is no longer here is refused before anything is uploaded', async () => {
	const directories = { audioPath: root, streamsPath: root, waveformsPath: root };
	const library = path.join(root, 'api/player/library.json');

	await fs.mkdir(path.dirname(library), { recursive: true });
	await fs.writeFile(path.join(root, 'A Mix.old.mp4'), '');
	await fs.writeFile(
		library,
		JSON.stringify([
			{ src: 'https://files.test/stream/A%20Mix.old.mp4' },
			{ url: 'https://files.test/waveform/A%20Mix.old.wavedata' },
		]),
	);

	await expect(assertBuiltAudioPresent(root, directories)).rejects.toMatchObject({
		detail: 'A Mix.old.wavedata',
	});

	await fs.writeFile(path.join(root, 'A Mix.old.wavedata'), '');

	await expect(assertBuiltAudioPresent(root, directories)).resolves.toBeUndefined();
});
