import type { MixAudioEntry } from '@xsynaptic/shared/schemas';

import { withStep } from '@xsynaptic/astro-scripts';
import { mixAudioPath } from '@xsynaptic/shared/constants';
import { MixAudioDocumentSchema, mixAudioVersion } from '@xsynaptic/shared/schemas';
import fs from 'node:fs/promises';
import path from 'node:path';

import type { MixSource } from '#audio/mix-sources.ts';

import { readAudioRecord } from '#audio/audio-records.ts';
import { contentDataPath } from '#shared/content-path.ts';

const tmpExtension = '.tmp';

interface ManifestOptions {
	mixes: Array<MixSource>;
	rootPath: string;
	streamsPath: string;
}

export async function generateAudioManifest({
	mixes,
	rootPath,
	streamsPath,
}: ManifestOptions): Promise<Array<MixAudioEntry>> {
	return withStep(`Manifest: ${String(mixes.length)} mixes`, async () => {
		const outputPath = path.resolve(rootPath, contentDataPath, mixAudioPath);
		const entries = await Promise.all(mixes.map((mix) => readManifestEntry(mix, streamsPath)));

		await fs.mkdir(path.dirname(outputPath), { recursive: true });
		await writeDocument(outputPath, entries);

		return entries;
	});
}

// The deploy probe needs a filename per location, and the manifest is the only place one is written
export async function readManifestFiles(rootPath: string) {
	const raw: unknown = JSON.parse(
		await fs.readFile(path.resolve(rootPath, contentDataPath, mixAudioPath), 'utf8'),
	);
	const { mixes } = MixAudioDocumentSchema.parse(raw);

	return {
		originals: mixes.flatMap((mix) => mix.sources),
		streams: mixes.map((mix) => mix.stream),
		waveforms: mixes.map((mix) => mix.waveform.path),
	};
}

async function readManifestEntry(
	{ base, files }: MixSource,
	streamsPath: string,
): Promise<MixAudioEntry> {
	const record = await readAudioRecord(streamsPath, base);

	if (record === undefined) throw new Error(`${base} has no audio record`);

	const { loudness, seconds, stream, waveform } = record;

	return { base, loudness, seconds, sources: files, stream, waveform };
}

// One row per line, so a diff names the mixes that changed; a 400-value overview pretty-printed is 27k lines
async function writeDocument(outputPath: string, entries: Array<MixAudioEntry>): Promise<void> {
	const rows = entries.map((entry) => `\t\t${JSON.stringify(entry)}`).join(',\n');
	const document = `{\n\t"mixes": [\n${rows}\n\t],\n\t"version": ${String(mixAudioVersion)}\n}\n`;
	const tmp = `${outputPath}${tmpExtension}`;

	await fs.writeFile(tmp, document, 'utf8');
	await fs.rename(tmp, outputPath);
}
