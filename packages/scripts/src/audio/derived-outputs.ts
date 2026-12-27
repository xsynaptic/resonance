import type { MixAudioEntry } from '@xsynaptic/shared/schemas';

import fs from 'node:fs/promises';
import path from 'node:path';

import type { AudioDirectories } from '#audio/audio-paths.ts';

const hashLength = 12;

export const recordExtension = '.json';
export const streamExtension = '.mp4';
export const waveformExtension = '.wavedata';

interface HashedOutput {
	base: string;
	directoryPath: string;
	extension: string;
	sha256: string;
}

export async function landHashedOutput(
	file: string,
	{ base, directoryPath, extension, sha256 }: HashedOutput,
): Promise<string> {
	const name = `${base}.${sha256.slice(0, hashLength)}${extension}`;

	await fs.rename(file, path.join(directoryPath, name));

	return name;
}

export async function removeUnusedOutputs(
	entries: Array<MixAudioEntry>,
	{ streamsPath, waveformsPath }: AudioDirectories,
): Promise<void> {
	const streamFiles = entries.flatMap(({ base, stream }) => [stream, `${base}${recordExtension}`]);
	const waveformFiles = entries.map(({ waveform }) => waveform.path);

	await removeOthers(streamsPath, streamFiles, [streamExtension, recordExtension]);
	await removeOthers(waveformsPath, waveformFiles, [waveformExtension]);
}

async function removeOthers(
	directoryPath: string,
	kept: Array<string>,
	extensions: Array<string>,
): Promise<void> {
	const names = await fs.readdir(directoryPath);
	const unused = names.filter(
		(name) => extensions.includes(path.extname(name)) && !kept.includes(name),
	);

	for (const name of unused) await fs.rm(path.join(directoryPath, name));
}
