import { createProgress, formatError, log, UserError, withStep } from '@xsynaptic/astro-scripts';
import fs from 'node:fs/promises';
import pLimit from 'p-limit';

import type { AcceptedIngest, DerivedStream, Reading } from '#athanor/athanor-manifests.ts';
import type { AthanorRun } from '#athanor/athanor-run.ts';
import type { AudioDirectories } from '#audio/audio-paths.ts';
import type { AudioInputs, AudioRecord } from '#audio/audio-records.ts';
import type { MixSource } from '#audio/mix-sources.ts';

import { withAthanor } from '#athanor/athanor-run.ts';
import { MixFault } from '#athanor/athanor-tool.ts';
import { findStaleReasons, readAudioInputs, writeAudioRecord } from '#audio/audio-records.ts';
import { landHashedOutput, streamExtension, waveformExtension } from '#audio/derived-outputs.ts';

const concurrency = 4;

interface DeriveStreamsOptions {
	directories: AudioDirectories;
	dryRun: boolean;
	mixes: Array<MixSource>;
	signal: AbortSignal;
	workPath: string;
}

interface PendingMix {
	inputs: AudioInputs;
	mix: MixSource;
	reasons: Array<string>;
}

export async function deriveStreams({
	directories,
	dryRun,
	mixes,
	signal,
	workPath,
}: DeriveStreamsOptions): Promise<void> {
	const pending = await findPending(mixes, directories);
	const text = `Streams and waveforms: ${String(mixes.length)} total, ${String(mixes.length - pending.length)} up to date, ${String(pending.length)} to derive`;

	await withStep(text, async () => {
		for (const { mix, reasons } of pending) log.detail(`${mix.base} (${reasons.join(', ')})`);

		if (dryRun || pending.length === 0) return;

		await fs.mkdir(directories.streamsPath, { recursive: true });
		await fs.mkdir(directories.waveformsPath, { recursive: true });

		await withAthanor({ audioPath: directories.audioPath, signal, workPath }, (run) =>
			derivePending(pending, directories, run),
		);
	});
}

async function findPending(
	mixes: Array<MixSource>,
	directories: AudioDirectories,
): Promise<Array<PendingMix>> {
	const checked = await Promise.all(
		mixes.map(async (mix) => {
			const inputs = await readAudioInputs(mix, directories.audioPath);

			return { inputs, mix, reasons: await findStaleReasons(mix.base, inputs, directories) };
		}),
	);

	return checked
		.filter(({ reasons }) => reasons.length > 0)
		.toSorted((left, right) => right.inputs.source.size - left.inputs.source.size);
}

async function derivePending(
	pending: Array<PendingMix>,
	directories: AudioDirectories,
	run: AthanorRun,
): Promise<void> {
	const limit = pLimit(concurrency);
	const progress = createProgress({ label: 'Streams', total: pending.length });
	const faults: Array<string> = [];

	await Promise.all(
		pending.map((job) =>
			limit(async () => {
				if (run.signal.aborted) return;

				try {
					log.detail(await deriveMix(job, directories, run));
					progress.tick();
				} catch (error) {
					if (error instanceof MixFault) faults.push(`${job.mix.base}: ${formatError(error)}`);
					else run.stop(error);
				}
			}),
		),
	);

	if (faults.length > 0 || run.signal.aborted) progress.fail();
	for (const fault of faults) log.error(fault);

	run.signal.throwIfAborted();

	if (faults.length > 0) throw new UserError(`${String(faults.length)} mix(es) failed to derive`);

	progress.succeed(`${String(pending.length)} mix(es) derived`);
}

async function deriveMix(
	{ inputs, mix }: PendingMix,
	{ streamsPath, waveformsPath }: AudioDirectories,
	{ tool }: AthanorRun,
): Promise<string> {
	const folder = mix.id;

	try {
		const { ingested, waveformPath } = await tool.ingest({ file: mix.file, folder });

		for (const { code, detail } of ingested.warnings) log.warn(`${mix.base}: ${code} (${detail})`);

		const { stream, streamPath } = await tool.deriveStream({
			audioBase: ingested.base.file,
			folder,
			tags: mix.tags,
		});
		const loudness = toLoudness(stream);
		const { waveform } = ingested.measurements;
		const waveformName = await landHashedOutput(waveformPath, {
			base: mix.base,
			directoryPath: waveformsPath,
			extension: waveformExtension,
			sha256: waveform.file.sha256,
		});
		const streamName = await landHashedOutput(streamPath, {
			base: mix.base,
			directoryPath: streamsPath,
			extension: streamExtension,
			sha256: stream.file.sha256,
		});

		await writeAudioRecord(streamsPath, mix.base, {
			bytes: { stream: stream.file.bytes, waveform: waveform.file.bytes },
			inputs,
			loudness,
			seconds: roundTo(ingested.probe.decoded_frames / ingested.probe.sample_rate, 1),
			stream: streamName,
			waveform: { ...toWaveformFacts(waveform), path: waveformName },
		});

		return `${streamName} (${String(loudness.truePeakDbtp)} dBTP, ${String(loudness.integratedLufs)} LUFS)`;
	} finally {
		await tool.clear(folder);
	}
}

function toLoudness({ decoded }: DerivedStream): AudioRecord['loudness'] {
	return {
		integratedLufs: readDecibels(decoded.integrated_lufs, 'integrated loudness'),
		truePeakDbtp: readDecibels(decoded.true_peak_dbtp, 'true peak'),
	};
}

function readDecibels(reading: Reading, label: string): number {
	if (reading.state === 'absent') {
		throw new MixFault(`the stream has no ${label}: ${reading.reason}`);
	}

	return roundTo(reading.value, 2);
}

function roundTo(value: number, digits: number): number {
	return Number(value.toFixed(digits));
}

function toWaveformFacts(
	waveform: AcceptedIngest['measurements']['waveform'],
): Omit<AudioRecord['waveform'], 'path'> {
	return {
		bands: waveform.bands,
		formatVersion: waveform.format_version,
		mode: waveform.mode,
		overview: waveform.overview,
		pairCount: waveform.pair_count,
		rmsRange: waveform.rms_range,
		sampleRate: waveform.sample_rate,
	};
}
