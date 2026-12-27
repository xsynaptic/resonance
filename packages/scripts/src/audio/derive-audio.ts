import {
	getCollectionEntries,
	log,
	runSubprocess,
	UserError,
	withAstroContent,
} from '@xsynaptic/astro-scripts';
import path from 'node:path';

import type { MixSource } from '#audio/mix-sources.ts';

import { getAudioDirectories } from '#audio/audio-paths.ts';
import { deriveStreams } from '#audio/derive-streams.ts';
import { removeUnusedOutputs } from '#audio/derived-outputs.ts';
import { generateAudioManifest } from '#audio/manifest.ts';
import { getMixSources } from '#audio/mix-sources.ts';
import { validateAudio } from '#audio/validate.ts';

interface DeriveAudioOptions {
	dryRun: boolean;
	rootPath: string;
	signal: AbortSignal;
}

export async function deriveAudio({ dryRun, rootPath, signal }: DeriveAudioOptions): Promise<void> {
	const directories = getAudioDirectories(rootPath);
	const mixes = await loadMixSources(rootPath);

	await validateAudio(mixes, directories.audioPath);

	await deriveStreams({
		directories,
		dryRun,
		mixes,
		signal,
		workPath: path.join(rootPath, '.cache/athanor'),
	});

	if (dryRun) return;

	const { streamsPath } = directories;
	const entries = await generateAudioManifest({ mixes, rootPath, streamsPath });

	// Until the manifest is written, the site names the files being replaced
	await removeUnusedOutputs(entries, directories);
}

async function loadMixSources(rootPath: string): Promise<Array<MixSource>> {
	await runSubprocess('Syncing content', ['pnpm', 'exec', 'astro', 'sync'], { cwd: rootPath });

	const { artists, mixes } = await withAstroContent(async (content) => ({
		artists: await getCollectionEntries(content, ['artists']),
		mixes: await getCollectionEntries(content, ['mixes']),
	}));
	const { problems, sources } = getMixSources(mixes, artists);

	if (problems.length > 0) {
		for (const problem of problems) log.error(problem);

		throw new UserError(`${String(problems.length)} problem(s) in the mixes; no audio was derived`);
	}

	if (sources.length === 0) throw new UserError('The content store has no mixes');

	return sources;
}
