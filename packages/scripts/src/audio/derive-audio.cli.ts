#!/usr/bin/env node
import { withAudioLock } from '#audio/audio-lock.ts';
import { getAudioLockPath } from '#audio/audio-paths.ts';
import { deriveAudio } from '#audio/derive-audio.ts';
import { runCommand } from '#shared/command.ts';

await runCommand({
	interrupted: 'finished mixes are kept, and the next run picks up the rest',
	name: 'derive-audio',
	options: {
		'dry-run': {
			default: false,
			description: 'List the mixes to derive, and why, without deriving them',
			type: 'boolean',
		},
	},
	async run({ rootPath, signal, values }) {
		if (values['dry-run']) {
			await deriveAudio({ dryRun: true, rootPath, signal });
			return;
		}

		await withAudioLock(getAudioLockPath(rootPath), () =>
			deriveAudio({ dryRun: false, rootPath, signal }),
		);
	},
	summary: 'Derive the stream and waveform of every new or changed mix',
	title: 'Derive audio',
});
