import { expect, test } from 'vitest';

import { getMixSources } from '#audio/mix-sources.ts';
import { makeEntry } from '#validate-content/validate-test-utils.ts';

const artists = [makeEntry({ collection: 'artists', data: { title: 'DJ Basilisk' }, id: 'dj' })];

function makeMix(id: string, data: Record<string, unknown>) {
	return makeEntry({
		data: {
			alias: { collection: 'artists', id: 'dj' },
			dateCreated: new Date('2021-06-01T00:00:00Z'),
			title: id,
			...data,
		},
		id,
	});
}

test('a mix is matched to its FLAC, whatever order its files are in', () => {
	const { problems, sources } = getMixSources(
		[makeMix('a-mix', { files: ['DJ - A.mp3', 'DJ - A.flac'] })],
		artists,
	);

	expect(problems).toEqual([]);
	expect(sources).toMatchObject([
		{ base: 'DJ - A', file: 'DJ - A.flac', files: ['DJ - A.flac', 'DJ - A.mp3'], id: 'a-mix' },
	]);
});

test('every problem in every mix is named', () => {
	const { problems } = getMixSources(
		[
			makeMix('no-flac', { files: ['a.mp3'] }),
			makeMix('two-flacs', { files: ['a.flac', 'b.flac'] }),
			makeMix('no-files-or-title', { title: '' }),
		],
		artists,
	);

	expect(problems).toEqual([
		'no-flac: `files` must name exactly one .flac',
		'two-flacs: `files` must name exactly one .flac',
		'no-files-or-title: `title` is blank',
		'no-files-or-title: `files` must name exactly one .flac',
	]);
});

test('a FLAC shared by two mixes and a file named apart from its FLAC are problems', () => {
	const { problems } = getMixSources(
		[
			makeMix('first', { files: ['a.flac', 'a.mp3'] }),
			makeMix('second', { files: ['a.flac'] }),
			makeMix('third', { files: ['b.flac', 'c.mp3'] }),
		],
		artists,
	);

	expect(problems).toEqual([
		'second: a.flac already belongs to first',
		'third: c.mp3 should share the name of b.flac',
	]);
});
