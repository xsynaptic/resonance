import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { audioSourceDir, streamsDir, waveformsDir } from '#audio/audio-paths.ts';
import { deployAudio, reapDerivedAudio } from '#deploy/deploy-audio.ts';

const config = {
	fileServerConfigOwner: '',
	fileServerConfigPath: '',
	filesUrl: '',
	remoteHost: 'host',
	siteUrl: '',
	stagingPath: '',
};

let root: string;

beforeEach(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), 'deploy-audio-'));
});

afterEach(async () => {
	vi.unstubAllEnvs();
	await fs.rm(root, { force: true, recursive: true });
});

test('audio records stay off the server, in the upload and in the reap', async () => {
	const log = path.join(root, 'rsync.log');

	await fs.writeFile(path.join(root, 'rsync'), `#!/bin/sh\necho "$*" >> "${log}"\n`, {
		mode: 0o755,
	});
	await fs.writeFile(path.join(root, 'ssh-add'), '#!/bin/sh\n', { mode: 0o755 });
	for (const directory of [audioSourceDir, streamsDir, waveformsDir]) {
		await fs.mkdir(path.join(root, directory), { recursive: true });
	}

	vi.stubEnv('PATH', `${root}:${process.env.PATH ?? ''}`);

	await deployAudio({ config, rootPath: root });
	await reapDerivedAudio({ config, rootPath: root });

	const text = await fs.readFile(log, 'utf8');
	const streamRuns = text.split('\n').filter((line) => line.endsWith('/stream/'));

	expect(streamRuns).toHaveLength(2);
	expect(streamRuns.filter((line) => !line.includes('--exclude=*.json'))).toEqual([]);
});
