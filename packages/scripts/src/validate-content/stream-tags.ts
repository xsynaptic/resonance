import type { ContentEntry } from '@xsynaptic/astro-scripts';

import { toValidationResult } from '@xsynaptic/astro-scripts';

import { getArtistNames, getStreamTags } from '#athanor/stream-tags.ts';

export function validateStreamTags(mixes: Array<ContentEntry>, artists: Array<ContentEntry>) {
	const artistNames = getArtistNames(artists);

	const issues = mixes.flatMap((mix) => {
		const result = getStreamTags(mix, artistNames);
		if ('tags' in result) return [];

		return result.problems.map((message) => ({ location: mix.filePath ?? mix.id, message }));
	});

	return toValidationResult(issues, {
		fail: `Found ${issues.length.toString()} stream tag problem(s)`,
		pass: 'Stream tags valid',
	});
}
