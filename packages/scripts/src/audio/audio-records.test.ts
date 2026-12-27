import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { AudioInputs, AudioRecord } from '#audio/audio-records.ts';

import { findStaleReasons, readAudioInputs, writeAudioRecord } from '#audio/audio-records.ts';

const base = 'DJ Basilisk - A Mix';
const mix = {
	file: `${base}.flac`,
	tags: { album: 'A Mix', artist: 'DJ Basilisk', date: '2021', title: 'A Mix' },
};
const stream = `${base}.0123456789ab.mp4`;
const wavedata = `${base}.0123456789ab.wavedata`;

let directory: string;
let inputs: AudioInputs;

function toRecord(recordInputs: AudioInputs): AudioRecord {
	return {
		bytes: { stream: stream.length, waveform: wavedata.length },
		inputs: recordInputs,
		loudness: { integratedLufs: -14.3, truePeakDbtp: 2.2 },
		seconds: 4247.1,
		stream,
		waveform: {
			bands: { medians: [196, 163, 133] },
			formatVersion: 2,
			mode: 'overall',
			overview: 'jJqj',
			pairCount: 731_632,
			path: wavedata,
			rmsRange: [168, 229],
			sampleRate: 44_100,
		},
	};
}

async function findReasons(current: AudioInputs = inputs): Promise<Array<string>> {
	return findStaleReasons(base, current, { streamsPath: directory, waveformsPath: directory });
}

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), 'audio-records-'));

	for (const name of [mix.file, stream, wavedata]) {
		await fs.writeFile(path.join(directory, name), name);
	}

	inputs = await readAudioInputs(mix, directory);
	await writeAudioRecord(directory, base, toRecord(inputs));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

test('a mix whose record matches is up to date', async () => {
	expect(await findReasons(await readAudioInputs(mix, directory))).toEqual([]);
});

test('a source replaced by an older file of the same size is stale', async () => {
	const longAgo = new Date('2001-01-01T00:00:00Z');

	await fs.utimes(path.join(directory, mix.file), longAgo, longAgo);

	expect(await findReasons(await readAudioInputs(mix, directory))).toEqual(['source file changed']);
});

test('a source of another size is stale even when its mtime was kept', async () => {
	const source = path.join(directory, mix.file);
	const { atime, mtime } = await fs.stat(source);

	await fs.appendFile(source, 'more');
	await fs.utimes(source, atime, mtime);

	expect(await findReasons(await readAudioInputs(mix, directory))).toContain('source file changed');
});

test.each(['title', 'artist', 'date'])('a changed %s is stale', async (tag) => {
	const changed = { ...mix, tags: { ...mix.tags, [tag]: 'changed' } };

	expect(await findReasons(await readAudioInputs(changed, directory))).toEqual([
		'title, artist or year changed',
	]);
});

test.each(['base', 'stream', 'waveform'])('a moved %s recipe is stale', async (output) => {
	const moved = { ...inputs, recipes: { ...inputs.recipes, [output]: 'moved' } };

	expect(await findReasons(moved)).toEqual([`${output} recipe changed`]);
});

test('every reason is given, so a title fix does not hide a missing file', async () => {
	await fs.rm(path.join(directory, stream));
	await fs.rm(path.join(directory, wavedata));

	expect(await findReasons({ ...inputs, tagsHash: 'changed' })).toEqual([
		'title, artist or year changed',
		'stream file missing or damaged',
		'waveform file missing or damaged',
	]);
});

test('a truncated output is derived again', async () => {
	await fs.truncate(path.join(directory, stream));

	expect(await findReasons()).toEqual(['stream file missing or damaged']);
});

test.each([
	['missing', undefined, 'no record'],
	['cut short', '{"inputs":', 'record unreadable'],
	['of an older shape', '{"stream":"a.mp4"}', 'record unreadable'],
])('a mix whose record is %s is derived again', async (_name, text, reason) => {
	const recordPath = path.join(directory, `${base}.json`);

	await (text === undefined ? fs.rm(recordPath) : fs.writeFile(recordPath, text));

	expect(await findReasons()).toEqual([reason]);
});
