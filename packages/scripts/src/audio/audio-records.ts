import type { Stats } from 'node:fs';

import { MixAudioEntrySchema } from '@xsynaptic/shared/schemas';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import type { StreamTags } from '#athanor/stream-tags.ts';
import type { AudioDirectories } from '#audio/audio-paths.ts';
import type { MixSource } from '#audio/mix-sources.ts';

import { toolRecipes } from '#athanor/athanor-manifests.ts';
import { recordExtension } from '#audio/derived-outputs.ts';
import { isPathPresent } from '#shared/utils.ts';

const tmpExtension = '.tmp';

const AudioInputsSchema = z.strictObject({
	recipes: z.strictObject({ base: z.string(), stream: z.string(), waveform: z.string() }),
	source: z.strictObject({ mtimeMs: z.number(), size: z.number() }),
	tagsHash: z.string(),
});

const AudioRecordSchema = MixAudioEntrySchema.pick({
	loudness: true,
	seconds: true,
	stream: true,
	waveform: true,
}).extend({
	bytes: z.strictObject({ stream: z.number(), waveform: z.number() }),
	inputs: AudioInputsSchema,
});

export type AudioInputs = z.infer<typeof AudioInputsSchema>;

export type AudioRecord = z.infer<typeof AudioRecordSchema>;

export async function readAudioInputs(
	{ file, tags }: Pick<MixSource, 'file' | 'tags'>,
	audioPath: string,
): Promise<AudioInputs> {
	const { mtimeMs, size }: Stats = await fs.stat(path.join(audioPath, file));

	return { recipes: toolRecipes, source: { mtimeMs, size }, tagsHash: hashTags(tags) };
}

export async function readAudioRecord(
	streamsPath: string,
	base: string,
): Promise<AudioRecord | undefined> {
	try {
		const parsed: unknown = JSON.parse(await fs.readFile(getRecordPath(streamsPath, base), 'utf8'));

		return AudioRecordSchema.parse(parsed);
	} catch {
		return undefined;
	}
}

export async function writeAudioRecord(
	streamsPath: string,
	base: string,
	record: AudioRecord,
): Promise<void> {
	const recordPath = getRecordPath(streamsPath, base);
	const tmp = `${recordPath}${tmpExtension}`;

	await fs.writeFile(tmp, `${JSON.stringify(record)}\n`, 'utf8');
	await fs.rename(tmp, recordPath);
}

export async function findStaleReasons(
	base: string,
	inputs: AudioInputs,
	{ streamsPath, waveformsPath }: Omit<AudioDirectories, 'audioPath'>,
): Promise<Array<string>> {
	const record = await readAudioRecord(streamsPath, base);

	if (record === undefined) {
		return [
			(await isPathPresent(getRecordPath(streamsPath, base))) ? 'record unreadable' : 'no record',
		];
	}

	const reasons = compareInputs(record.inputs, inputs);

	if ((await readSize(path.join(streamsPath, record.stream))) !== record.bytes.stream) {
		reasons.push('stream file missing or damaged');
	}
	if ((await readSize(path.join(waveformsPath, record.waveform.path))) !== record.bytes.waveform) {
		reasons.push('waveform file missing or damaged');
	}

	return reasons;
}

function compareInputs(recorded: AudioInputs, current: AudioInputs): Array<string> {
	const reasons: Array<string> = [];

	if (
		recorded.source.size !== current.source.size ||
		recorded.source.mtimeMs !== current.source.mtimeMs
	) {
		reasons.push('source file changed');
	}
	for (const output of ['base', 'stream', 'waveform'] as const) {
		if (recorded.recipes[output] !== current.recipes[output]) {
			reasons.push(`${output} recipe changed`);
		}
	}
	if (recorded.tagsHash !== current.tagsHash) reasons.push('title, artist or year changed');

	return reasons;
}

async function readSize(file: string): Promise<number | undefined> {
	try {
		const { size } = await fs.stat(file);

		return size;
	} catch {
		return undefined;
	}
}

function getRecordPath(streamsPath: string, base: string): string {
	return path.join(streamsPath, `${base}${recordExtension}`);
}

function hashTags({ album, artist, date, title }: StreamTags): string {
	return crypto
		.createHash('sha256')
		.update(JSON.stringify([album, artist, date, title]))
		.digest('hex')
		.slice(0, 12);
}
