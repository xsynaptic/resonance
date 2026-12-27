import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { withAudioLock } from '#audio/audio-lock.ts';

let directory: string;
let lockPath: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), 'audio-lock-'));
	lockPath = path.join(directory, 'cache/audio-lock.sqlite');
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

test('a second run is refused while the first is going', async () => {
	await withAudioLock(lockPath, async () => {
		await expect(withAudioLock(lockPath, () => Promise.resolve())).rejects.toThrow('in progress');
	});
});

test('a failed run releases the lock', async () => {
	await expect(withAudioLock(lockPath, () => Promise.reject(new Error('failed')))).rejects.toThrow(
		'failed',
	);

	await expect(withAudioLock(lockPath, () => Promise.resolve('ran'))).resolves.toBe('ran');
});
