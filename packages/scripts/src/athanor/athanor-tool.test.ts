import type { SubprocessResult } from '@xsynaptic/astro-scripts';

import { UserError } from '@xsynaptic/astro-scripts';
import { existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import type { DockerRunner } from '#athanor/athanor-tool.ts';

import {
	athanorImage,
	readDerivedStream,
	readIngestManifest,
	toolRecipes,
} from '#athanor/athanor-manifests.ts';
import { assertToolRecipes, createAthanorTool, MixFault } from '#athanor/athanor-tool.ts';

let workPath: string;

interface Answer {
	exitCode: number;
	leftover?: string;
	manifest?: string;
}

function readFixture(name: string): string {
	return readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8');
}

function toResult(exitCode: number, stdout = ''): SubprocessResult {
	return { exitCode, stderr: 'what went wrong', stdout };
}

function fakeDocker(answers: Array<Answer>) {
	const calls: Array<{ args: Array<string>; found: Array<string> }> = [];

	const runDocker: DockerRunner = async (args) => {
		const answer = answers[calls.length];
		if (answer === undefined) throw new Error('called more often than expected');

		const out = path.join(workPath, (args.at(-1) ?? '').replace('/work/', ''));

		calls.push({ args, found: existsSync(out) ? await fs.readdir(out) : [] });
		await fs.mkdir(out, { recursive: true });

		if (answer.leftover) await fs.writeFile(path.join(out, answer.leftover), 'half a file');
		if (answer.manifest) await fs.writeFile(path.join(out, 'manifest.json'), answer.manifest);

		return toResult(answer.exitCode);
	};

	return { calls, runDocker };
}

function printRecipes(recipes: object): DockerRunner {
	return () => Promise.resolve(toResult(0, JSON.stringify(recipes)));
}

function setUp(answers: Array<Answer>, signal = new AbortController().signal) {
	const { calls, runDocker } = fakeDocker(answers);
	const tool = createAthanorTool({
		audioPath: '/library',
		retryDelayMs: 0,
		runDocker,
		signal,
		workPath,
	});

	return { calls, ingest: () => tool.ingest({ file: 'A Mix.flac', folder: 'a-mix' }) };
}

async function catchError(promise: Promise<unknown>): Promise<unknown> {
	try {
		await promise;
	} catch (error) {
		return error;
	}

	throw new Error('expected a rejection');
}

beforeEach(async () => {
	workPath = await fs.mkdtemp(path.join(os.tmpdir(), 'athanor-tool-'));
});

afterEach(async () => {
	await fs.rm(workPath, { force: true, recursive: true });
});

describe('exit codes', () => {
	test('a refused source fails its mix with the reason from the manifest', async () => {
		const { ingest } = setUp([{ exitCode: 65, manifest: readFixture('ingest-refused.json') }]);
		const error = await catchError(ingest());

		expect(error).toBeInstanceOf(MixFault);
		expect(String(error)).toContain('A Mix.flac: truncated');
	});

	test.each([70, 101, 137])('%i fails its mix without a retry', async (exitCode) => {
		const { calls, ingest } = setUp([{ exitCode }]);

		expect(await catchError(ingest())).toBeInstanceOf(MixFault);
		expect(calls).toHaveLength(1);
	});

	test.each([64, 125])('%s stops the run without a retry', async (exitCode) => {
		const { calls, ingest } = setUp([{ exitCode }]);
		const error = await catchError(ingest());

		expect(error).toBeInstanceOf(UserError);
		expect(error).not.toBeInstanceOf(MixFault);
		expect(calls).toHaveLength(1);
	});

	test('137 says that several in a row point at the memory Docker has', async () => {
		const { ingest } = setUp([{ exitCode: 137 }]);

		expect(String(await catchError(ingest()))).toMatch(/several .* in a row .* Docker's memory/iu);
	});

	test('137 from a container the run stopped ends the run, not the mix', async () => {
		const reason = new Error('interrupted');
		const { calls, ingest } = setUp([{ exitCode: 137 }], AbortSignal.abort(reason));

		expect(await catchError(ingest())).toBe(reason);
		expect(calls).toHaveLength(1);
	});

	test('75 is retried, each time into an emptied folder', async () => {
		const { calls, ingest } = setUp([
			{ exitCode: 75, leftover: 'base.flac' },
			{ exitCode: 75, leftover: 'base.flac' },
			{ exitCode: 0, manifest: readFixture('ingest-accepted.json') },
		]);

		await ingest();

		expect(calls.map(({ found }) => found)).toEqual([[], [], []]);
	});

	test('75 stops the run once its retries are used up', async () => {
		const { calls, ingest } = setUp([{ exitCode: 75 }, { exitCode: 75 }, { exitCode: 75 }]);
		const error = await catchError(ingest());

		expect(error).toBeInstanceOf(UserError);
		expect(calls).toHaveLength(3);
	});
});

describe('jobs', () => {
	test('the library is mounted read-only', async () => {
		const { calls, ingest } = setUp([
			{ exitCode: 0, manifest: readFixture('ingest-accepted.json') },
		]);

		await ingest();

		expect(calls[0]?.args).toContain('/library:/audio:ro');
	});
});

describe('pins', () => {
	const printed = { ...toolRecipes, stream: { '128': toolRecipes.stream, '160': 'e3d2ef40' } };

	test('fail with a hint when docker is not installed', async () => {
		const error = await catchError(
			assertToolRecipes(() => Promise.reject(new Error('spawn docker ENOENT'))),
		);

		expect(error).toMatchObject({ detail: expect.stringContaining('Start Docker') as string });
	});

	test('pass when the image prints the pinned recipes', async () => {
		await expect(assertToolRecipes(printRecipes(printed))).resolves.toBeUndefined();
	});

	test.each([
		['base', { ...printed, base: 'moved' }],
		['stream', { ...printed, stream: { '160': toolRecipes.stream } }],
		['waveform', { ...printed, waveform: 'moved' }],
	])('fail before any mix when the %s recipe differs', async (output, recipes) => {
		const error = await catchError(assertToolRecipes(printRecipes(recipes)));

		expect(error).toMatchObject({ detail: expect.stringContaining(`${output} is`) as string });
	});

	test('match the fixtures, so a version bump without new fixtures fails', () => {
		const ingested = readIngestManifest(readFixture('ingest-accepted.json'));
		const versions = ['ingest-accepted.json', 'ingest-refused.json', 'derive-stream.json'].map(
			(name) =>
				`athanor:${(JSON.parse(readFixture(name)) as { tool: { version: string } }).tool.version}`,
		);

		expect(new Set(versions)).toEqual(new Set([athanorImage]));
		expect(ingested).toMatchObject({
			base: { recipe: toolRecipes.base },
			measurements: { waveform: { recipe: toolRecipes.waveform } },
		});
		expect(readDerivedStream(readFixture('derive-stream.json')).recipe).toBe(toolRecipes.stream);
	});
});
