import { z } from 'zod';

import type { StreamTags } from '#athanor/stream-tags.ts';

export const athanorImage = 'athanor:0.4.1';

const streamBitrateKbps = 128;

// The other recipes do not move when the base does
export const toolRecipes = {
	base: '077fa51e',
	stream: 'd1d323ea',
	waveform: 'f2510de4',
} as const;

const envelope = { schema_version: z.literal(4) };

const outputFileSchema = z.object({
	bytes: z.number().int().positive(),
	name: z.string().regex(/^[\w.-]+$/u),
	sha256: z.string().regex(/^[0-9a-f]{64}$/u),
});

const readingSchema = z.discriminatedUnion('state', [
	z.object({ state: z.literal('value'), value: z.number() }),
	z.object({ reason: z.string(), state: z.literal('absent') }),
]);

const noticeSchema = z.object({ code: z.string(), detail: z.string() });

const waveformSchema = z.object({
	bands: z.object({ medians: z.tuple([z.number(), z.number(), z.number()]) }),
	file: outputFileSchema,
	format_version: z.literal(2),
	mode: z.literal('overall'),
	overview: z.string(),
	pair_count: z.number(),
	recipe: z.string(),
	rms_range: z.tuple([z.number(), z.number()]),
	sample_rate: z.number(),
});

const acceptedIngestSchema = z.object({
	...envelope,
	base: z.object({ file: outputFileSchema, recipe: z.string() }),
	measurements: z.object({ waveform: waveformSchema }),
	outcome: z.literal('accepted'),
	probe: z.object({
		decoded_frames: z.number().int().positive(),
		sample_rate: z.number().int().positive(),
	}),
	warnings: noticeSchema.array(),
});

const ingestManifestSchema = z.discriminatedUnion('outcome', [
	acceptedIngestSchema,
	z.object({ ...envelope, outcome: z.literal('refused'), refusal: noticeSchema }),
]);

const deriveManifestSchema = z.object({
	...envelope,
	renditions: z.tuple([
		z.object({
			decoded: z.object({ integrated_lufs: readingSchema, true_peak_dbtp: readingSchema }),
			file: outputFileSchema,
			recipe: z.string(),
			rendition: z.literal('stream'),
		}),
	]),
});

const recipesSchema = z.object({
	base: z.string(),
	stream: z.record(z.string(), z.string()),
	waveform: z.string(),
});

export type AcceptedIngest = z.infer<typeof acceptedIngestSchema>;
export type DerivedStream = z.infer<typeof deriveManifestSchema>['renditions'][0];
export type Reading = z.infer<typeof readingSchema>;

export function readIngestManifest(text: string) {
	return ingestManifestSchema.parse(JSON.parse(text));
}

export function readDerivedStream(text: string): DerivedStream {
	return deriveManifestSchema.parse(JSON.parse(text)).renditions[0];
}

export function toStreamJob(audioBaseSha256: string, tags: StreamTags) {
	return {
		base_sha256: audioBaseSha256,
		renditions: [{ bitrate_kbps: streamBitrateKbps, rendition: 'stream' }],
		tags,
	};
}

export function findMovedRecipes(text: string): Array<string> {
	const printed = recipesSchema.parse(JSON.parse(text));
	const current = {
		base: printed.base,
		stream: printed.stream[String(streamBitrateKbps)],
		waveform: printed.waveform,
	};

	return (['base', 'stream', 'waveform'] as const)
		.filter((output) => current[output] !== toolRecipes[output])
		.map((output) => `${output} is ${String(current[output])}, pinned as ${toolRecipes[output]}`);
}
