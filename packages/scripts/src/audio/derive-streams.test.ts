import { existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { AudioDirectories } from '#audio/audio-paths.ts';
import type { MixSource } from '#audio/mix-sources.ts';

import { deriveStreams } from '#audio/derive-streams.ts';
import { removeUnusedOutputs } from '#audio/derived-outputs.ts';
import { generateAudioManifest, readManifestFiles } from '#audio/manifest.ts';

const fixturesPath = path.join(import.meta.dirname, '../athanor/fixtures');
const fakeDocker = path.join(fixturesPath, 'fake-docker.ts');
const streamHash = readHash('derive-stream.json', 'stream.mp4');
const waveformHash = readHash('ingest-accepted.json', 'waveform.wavedata');

let directories: AudioDirectories;
let root: string;

function readHash(fixture: string, file: string): string {
	const text = readFileSync(path.join(fixturesPath, fixture), 'utf8');
	const [, sha256 = ''] =
		new RegExp(`"name": "${file}",[^}]*"sha256": "([0-9a-f]+)"`, 'u').exec(text) ?? [];

	return sha256.slice(0, 12);
}

function getMix(base: string): MixSource {
	return {
		base,
		file: `${base}.flac`,
		files: [`${base}.flac`, `${base}.mp3`],
		id: base.toLowerCase().replaceAll(' ', '-'),
		tags: { album: base, artist: 'DJ Basilisk', date: '2021', title: base },
	};
}

async function writeSourcesLargestFirst(mixes: Array<MixSource>): Promise<void> {
	for (const [index, { file }] of mixes.entries()) {
		const source = path.join(directories.audioPath, file);

		if (!existsSync(source)) await fs.writeFile(source, 'x'.repeat(mixes.length - index));
	}
}

async function derive(names: Array<string>, signal = new AbortController().signal) {
	const mixes = names.map((name) => getMix(name));

	await writeSourcesLargestFirst(mixes);
	await deriveStreams({
		directories,
		dryRun: false,
		mixes,
		signal,
		workPath: path.join(root, 'work'),
	});

	return mixes;
}

async function readCalls(): Promise<Array<Array<string>>> {
	const file = path.join(root, 'calls.jsonl');
	if (!existsSync(file)) return [];

	const text = await fs.readFile(file, 'utf8');

	return text
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line) as Array<string>);
}

async function readIngested(): Promise<Array<string>> {
	const calls = await readCalls();

	return calls.flatMap((args) => args.filter((arg) => arg.startsWith('/audio/')));
}

beforeEach(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), 'derive-streams-'));
	directories = {
		audioPath: path.join(root, 'audio'),
		streamsPath: path.join(root, 'streams'),
		waveformsPath: path.join(root, 'waveforms'),
	};

	for (const directory of Object.values(directories) as Array<string>) await fs.mkdir(directory);

	await fs.writeFile(
		path.join(root, 'docker'),
		`#!/bin/sh\nexec "${process.execPath}" "${fakeDocker}" "$@"\n`,
		{ mode: 0o755 },
	);
	vi.stubEnv('FAKE_DOCKER_PATH', root);
	vi.stubEnv('PATH', `${root}:${process.env.PATH ?? ''}`);
});

afterEach(async () => {
	vi.unstubAllEnvs();
	await fs.rm(root, { force: true, recursive: true });
});

describe('a finished run', () => {
	test('puts every mix in the manifest with its own stream and waveform', async () => {
		const mixes = await derive(['A Mix', 'B Mix']);

		await generateAudioManifest({ mixes, rootPath: root, streamsPath: directories.streamsPath });

		expect(await readManifestFiles(root)).toMatchObject({
			streams: [`A Mix.${streamHash}.mp4`, `B Mix.${streamHash}.mp4`],
			waveforms: [`A Mix.${waveformHash}.wavedata`, `B Mix.${waveformHash}.wavedata`],
		});
	});

	test('leaves nothing for the next one, which never calls Docker', async () => {
		await derive(['A Mix']);

		const { length } = await readCalls();

		await derive(['A Mix']);

		expect(await readCalls()).toHaveLength(length);
		expect(existsSync(path.join(root, 'work'))).toBe(false);
	});

	test('never lets Docker pull the image', async () => {
		await derive(['A Mix']);

		const calls = await readCalls();
		const runs = calls.filter(([command]) => command === 'run').map((args) => args.join(' '));

		expect(runs).toHaveLength(3);
		expect(runs.filter((run) => !run.includes('--pull never'))).toEqual([]);
	});
});

describe('a mix that fails', () => {
	test.each(['Fault', 'Killed'])('fails the run but not the other mixes: %s', async (failing) => {
		await expect(derive([failing, 'A Mix'])).rejects.toThrow('1 mix(es) failed');

		expect(existsSync(path.join(directories.streamsPath, 'A Mix.json'))).toBe(true);
		expect(existsSync(path.join(directories.streamsPath, `${failing}.json`))).toBe(false);
	});
});

describe('a run that stops', () => {
	const slowMixes = ['Slow 1', 'Slow 2', 'Slow 3'];

	test('on a caller fault, starts no more mixes and does not wait for the ones running', async () => {
		await expect(derive(['Bug', ...slowMixes, 'A Mix'])).rejects.toThrow('exited 64');

		expect(await readIngested()).not.toContain('/audio/A Mix.flac');
	});

	test('on Ctrl-C, removes the containers it leaves behind', async () => {
		const controller = new AbortController();
		const reason = new Error('interrupted');
		const settled = Promise.allSettled([derive(['Slow 1'], controller.signal)]);

		await vi.waitFor(
			async () => {
				expect(await readIngested()).toHaveLength(1);
			},
			{ timeout: 4000 },
		);
		await fs.writeFile(path.join(root, 'containers'), 'abc\n');
		controller.abort(reason);

		expect(await settled).toEqual([{ reason, status: 'rejected' }]);
		expect(await readCalls()).toContainEqual(['rm', '--force', 'abc']);
	});
});

test('containers left by an earlier run are removed before the first mix', async () => {
	await fs.writeFile(path.join(root, 'containers'), 'abc\n');
	await derive(['A Mix']);

	const calls = await readCalls();
	const removal = calls.findIndex(([command]) => command === 'rm');

	expect(calls[removal]).toEqual(['rm', '--force', 'abc']);
	expect(removal).toBeLessThan(calls.findIndex((args) => args.includes('ingest')));
});

test('files the manifest does not name outlive the derivation, then go', async () => {
	const { streamsPath, waveformsPath } = directories;
	const oldStream = 'A Mix.bbbbbbbbbbbb.mp4';
	const oldWaveform = 'A Mix.bbbbbbbbbbbb.wavedata';
	const renamed = ['Old Name.bbbbbbbbbbbb.mp4', 'Old Name.json'];

	for (const name of [oldStream, ...renamed]) await fs.writeFile(path.join(streamsPath, name), '');
	await fs.writeFile(path.join(waveformsPath, oldWaveform), '');

	const mixes = await derive(['A Mix']);

	expect(await fs.readdir(streamsPath)).toContain(oldStream);
	expect(await fs.readdir(waveformsPath)).toContain(oldWaveform);

	const entries = await generateAudioManifest({ mixes, rootPath: root, streamsPath });

	await removeUnusedOutputs(entries, directories);

	expect(new Set(await fs.readdir(streamsPath))).toEqual(
		new Set([`A Mix.${streamHash}.mp4`, 'A Mix.json']),
	);
	expect(await fs.readdir(waveformsPath)).toEqual([`A Mix.${waveformHash}.wavedata`]);
});
