import { expect, test } from 'vitest';

import { validateStreamTags } from '#validate-content/stream-tags.ts';
import { makeEntry } from '#validate-content/validate-test-utils.ts';

const artists = [
	makeEntry({ collection: 'artists', data: { title: 'DJ Basilisk' }, id: 'dj-basilisk' }),
];

const validData = {
	alias: { collection: 'artists', id: 'dj-basilisk' },
	dateCreated: new Date('2021-06-01T00:00:00Z'),
	title: 'A Mix',
};

test('reports every problem of every bad mix and leaves good ones out', () => {
	const mixes = [
		makeEntry({ data: validData, filePath: 'mixes/good.mdx', id: 'good' }),
		makeEntry({
			data: { ...validData, alias: undefined, title: ' ' },
			filePath: 'mixes/two-problems.mdx',
			id: 'two-problems',
		}),
		makeEntry({
			data: { ...validData, alias: { collection: 'artists', id: 'nobody' } },
			filePath: 'mixes/unknown-alias.mdx',
			id: 'unknown-alias',
		}),
	];

	expect(validateStreamTags(mixes, artists)).toMatchObject({
		issues: [
			{ location: 'mixes/two-problems.mdx', message: '`title` is blank' },
			{ location: 'mixes/two-problems.mdx', message: '`alias` is missing' },
			{
				location: 'mixes/unknown-alias.mdx',
				message: '`alias` names an unknown artist, "nobody"',
			},
		],
		status: 'fail',
	});
});
