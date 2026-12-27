import type { SubprocessResult } from '@xsynaptic/astro-scripts';

import { formatError, readSubprocess, UserError } from '@xsynaptic/astro-scripts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';

import type { AcceptedIngest, DerivedStream } from '#athanor/athanor-manifests.ts';
import type { StreamTags } from '#athanor/stream-tags.ts';

import {
	athanorImage,
	findMovedRecipes,
	readDerivedStream,
	readIngestManifest,
	toStreamJob,
} from '#athanor/athanor-manifests.ts';
import { clearWorkFolder } from '#athanor/work-folder.ts';

const runLabel = 'resonance.athanor.run';

const containerAudioRoot = '/audio';
const containerWorkRoot = '/work';

// Athanor needs at least 1 GB for the largest files it accepts
const containerMemory = '1g';

const toolAttempts = 3;

const exitCodes = {
	done: 0,
	internal: 70,
	killed: 137,
	panic: 101,
	refused: 65,
	retry: 75,
} as const;

const killedHint =
	"The container was killed, usually for memory. Several of these in a row point at Docker's memory rather than the files";

export class MixFault extends Error {}

export type DockerRunner = (args: Array<string>) => Promise<SubprocessResult>;

export interface AthanorTool {
	clear: (folder: string) => Promise<void>;
	deriveStream: (options: {
		audioBase: AcceptedIngest['base']['file'];
		folder: string;
		tags: StreamTags;
	}) => Promise<{ stream: DerivedStream; streamPath: string }>;
	ingest: (options: {
		file: string;
		folder: string;
	}) => Promise<{ ingested: AcceptedIngest; waveformPath: string }>;
}

export function createDockerRunner(signal: AbortSignal): DockerRunner {
	return (args) => readSubprocess(['docker', ...args], { allowFailure: true, signal });
}

// Otherwise Docker looks for a missing image on Docker Hub, where anyone could own the name
const runFlags = ['run', '--rm', '--pull', 'never', '--network', 'none'];

const setupHint =
	'Start Docker, or build the image with `cargo xtask image` in the athanor repository';

export async function assertToolRecipes(runDocker: DockerRunner): Promise<void> {
	const result = await printRecipes(runDocker);

	if (result.exitCode !== exitCodes.done) {
		throw new UserError(`${athanorImage} did not run: ${getLastLines(result.stderr)}`, {
			detail: setupHint,
		});
	}

	const moved = findMovedRecipes(result.stdout);

	if (moved.length > 0) {
		throw new UserError(`${athanorImage} does not match the recipes pinned in toolRecipes`, {
			detail: moved.join('\n'),
		});
	}
}

async function printRecipes(runDocker: DockerRunner): Promise<SubprocessResult> {
	try {
		return await runDocker([...runFlags, athanorImage, 'recipes']);
	} catch (error) {
		throw new UserError(`docker did not start: ${formatError(error)}`, {
			cause: error,
			detail: setupHint,
		});
	}
}

export async function removeContainers(): Promise<void> {
	// The default signal is already aborted after Ctrl-C
	const { signal } = new AbortController();
	const { stdout } = await readSubprocess(
		['docker', 'ps', '--all', '--quiet', '--filter', `label=${runLabel}`],
		{ signal },
	);
	const ids = splitLines(stdout);

	if (ids.length === 0) return;

	await readSubprocess(['docker', 'rm', '--force', ...ids], { allowFailure: true, signal });
}

export function createAthanorTool({
	audioPath,
	retryDelayMs = 2000,
	runDocker,
	signal,
	workPath,
}: {
	audioPath: string;
	retryDelayMs?: number;
	runDocker: DockerRunner;
	signal: AbortSignal;
	workPath: string;
}): AthanorTool {
	// `--init` alone signals athanor but not its encoders
	const jobFlags = [
		...runFlags,
		'--init',
		'--env',
		'TINI_KILL_PROCESS_GROUP=1',
		'--memory',
		containerMemory,
		'--label',
		runLabel,
		'--volume',
		`${audioPath}:${containerAudioRoot}:ro`,
		'--volume',
		`${workPath}:${containerWorkRoot}`,
		athanorImage,
	];

	async function run(args: Array<string>, folder: string): Promise<SubprocessResult> {
		const dockerArgs = [...jobFlags, ...args, '--out', path.posix.join(containerWorkRoot, folder)];

		for (let attempt = 1; ; attempt += 1) {
			await clearWorkFolder(path.join(workPath, folder));

			const result = await runDocker(dockerArgs);

			// A container killed by stopping the run also exits 137
			signal.throwIfAborted();

			if (attempt === toolAttempts || result.exitCode !== exitCodes.retry) return result;

			await setTimeout(retryDelayMs * attempt, undefined, { signal });
		}
	}

	return {
		clear: (folder) => clearWorkFolder(path.join(workPath, folder)),
		async deriveStream({ audioBase, folder, tags }) {
			const jobFile = `${folder}/job.json`;

			await fs.writeFile(
				path.join(workPath, jobFile),
				JSON.stringify(toStreamJob(audioBase.sha256, tags)),
			);

			const out = `${folder}/derive`;
			const result = await run(
				[
					'derive',
					'--job',
					path.posix.join(containerWorkRoot, jobFile),
					path.posix.join(containerWorkRoot, getIngestFolder(folder), audioBase.name),
				],
				out,
			);

			assertDone('derive', result);

			const stream = readDerivedStream(await readManifestText(path.join(workPath, out)));

			return { stream, streamPath: path.join(workPath, out, stream.file.name) };
		},
		async ingest({ file, folder }) {
			const out = getIngestFolder(folder);

			await fs.mkdir(path.join(workPath, folder), { recursive: true });

			const result = await run(
				['ingest', path.posix.join(containerAudioRoot, file), '--analyses', 'waveform'],
				out,
			);

			if (result.exitCode !== exitCodes.refused) assertDone('ingest', result);

			const manifest = readIngestManifest(await readManifestText(path.join(workPath, out)));

			if (manifest.outcome === 'refused') {
				const { code, detail } = manifest.refusal;

				throw new MixFault(`athanor refused ${file}: ${code} (${detail})`);
			}

			assertDone('ingest', result);

			const { name } = manifest.measurements.waveform.file;

			return { ingested: manifest, waveformPath: path.join(workPath, out, name) };
		},
	};
}

function getIngestFolder(folder: string): string {
	return `${folder}/ingest`;
}

function assertDone(command: string, { exitCode, stderr }: SubprocessResult): void {
	if (exitCode === exitCodes.done) return;

	const message = `athanor ${command} exited ${String(exitCode)}: ${getLastLines(stderr)}`;

	if (exitCode === exitCodes.killed) throw new MixFault(`${message}\n${killedHint}`);

	if (
		exitCode === exitCodes.refused ||
		exitCode === exitCodes.internal ||
		exitCode === exitCodes.panic
	) {
		throw new MixFault(message);
	}

	throw new UserError(message);
}

function getLastLines(text: string): string {
	return splitLines(text).slice(-3).join('\n');
}

function readManifestText(folder: string): Promise<string> {
	return fs.readFile(path.join(folder, 'manifest.json'), 'utf8');
}

function splitLines(text: string): Array<string> {
	return text
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '');
}
