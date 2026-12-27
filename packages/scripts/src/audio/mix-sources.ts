import type { ContentEntry } from '@xsynaptic/astro-scripts';

import path from 'node:path';

import type { StreamTags } from '#athanor/stream-tags.ts';

import { getArtistNames, getStreamTags } from '#athanor/stream-tags.ts';

const sourceExtension = '.flac';

export interface MixSource {
	base: string;
	file: string;
	files: Array<string>;
	id: string;
	tags: StreamTags;
}

export function getMixSources(mixes: Array<ContentEntry>, artists: Array<ContentEntry>) {
	const artistNames = getArtistNames(artists);
	const problems: Array<string> = [];
	const sources: Array<MixSource> = [];
	const claimed = new Map<string, string>();

	for (const mix of mixes) {
		const files = readFiles(mix.data.files);
		const [file, ...others] = files.filter((name) => name.endsWith(sourceExtension));
		const result = getStreamTags(mix, artistNames);

		if ('problems' in result) {
			problems.push(...result.problems.map((problem) => `${mix.id}: ${problem}`));
		}
		if (file === undefined || others.length > 0) {
			problems.push(`${mix.id}: \`files\` must name exactly one ${sourceExtension}`);
			continue;
		}

		const base = file.slice(0, -sourceExtension.length);
		const strays = files.filter((name) => path.parse(name).name !== base);
		const claimant = claimed.get(file);

		if (strays.length > 0) {
			problems.push(`${mix.id}: ${strays.join(', ')} should share the name of ${file}`);
		}
		if (claimant !== undefined) problems.push(`${mix.id}: ${file} already belongs to ${claimant}`);

		claimed.set(file, mix.id);

		if ('tags' in result) {
			sources.push({
				base,
				file,
				files: files.toSorted((left, right) => left.localeCompare(right)),
				id: mix.id,
				tags: result.tags,
			});
		}
	}

	return {
		problems,
		sources: sources.toSorted((left, right) => left.base.localeCompare(right.base)),
	};
}

function readFiles(value: unknown): Array<string> {
	if (!Array.isArray(value)) return [];

	return (value as Array<unknown>).filter((file): file is string => typeof file === 'string');
}
