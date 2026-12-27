import { afterEach, describe, expect, test, vi } from 'vitest';

import { getStreamTags } from '#athanor/stream-tags.ts';
import { makeEntry } from '#validate-content/validate-test-utils.ts';

const artistNames = new Map([
	['blank', ' '],
	['dj-basilisk', 'DJ Basilisk'],
	['nul', 'DJ\0Basilisk'],
]);

function makeMix(data: Record<string, unknown> = {}) {
	return makeEntry({
		data: {
			alias: { collection: 'artists', id: 'dj-basilisk' },
			dateCreated: new Date('2021-06-01T00:00:00Z'),
			title: 'A Mix',
			...data,
		},
		id: 'a-mix',
	});
}

afterEach(() => {
	vi.unstubAllEnvs();
});

describe('getStreamTags', () => {
	test('tags the stream with the title twice, the artist name and the year', () => {
		expect(getStreamTags(makeMix(), artistNames)).toEqual({
			tags: { album: 'A Mix', artist: 'DJ Basilisk', date: '2021', title: 'A Mix' },
		});
	});

	test('reads the year in UTC when the local day is still in December', () => {
		vi.stubEnv('TZ', 'America/Toronto');
		const dateCreated = new Date('2006-01-01T00:00:00Z');

		expect(dateCreated.getFullYear()).toBe(2005);
		expect(getStreamTags(makeMix({ dateCreated }), artistNames)).toMatchObject({
			tags: { date: '2006' },
		});
	});

	test.each([
		['an empty title', { title: '' }, '`title` is blank'],
		['a whitespace title', { title: ' \t' }, '`title` is blank'],
		['a NUL in the title', { title: 'A\0Mix' }, '`title` contains a NUL character'],
		['no alias', { alias: undefined }, '`alias` is missing'],
		[
			'an unknown alias',
			{ alias: { collection: 'artists', id: 'nobody' } },
			'`alias` names an unknown artist, "nobody"',
		],
		[
			'a blank artist name',
			{ alias: { collection: 'artists', id: 'blank' } },
			'`alias` artist "blank" `title` is blank',
		],
		[
			'a NUL in the artist name',
			{ alias: { collection: 'artists', id: 'nul' } },
			'`alias` artist "nul" `title` contains a NUL character',
		],
		[
			'a year before 1000',
			{ dateCreated: new Date('0999-12-31T00:00:00Z') },
			'`dateCreated` has no four-digit year from 1000',
		],
		[
			'a year past 9999',
			{ dateCreated: new Date('+010000-01-01T00:00:00Z') },
			'`dateCreated` has no four-digit year from 1000',
		],
		[
			'an invalid date',
			{ dateCreated: new Date('never') },
			'`dateCreated` has no four-digit year from 1000',
		],
	])('names the problem with %s', (_name, data, problem) => {
		expect(getStreamTags(makeMix(data), artistNames)).toEqual({ problems: [problem] });
	});

	test('names every problem at once', () => {
		const mix = makeMix({ alias: undefined, dateCreated: new Date('never'), title: '' });

		expect(getStreamTags(mix, artistNames)).toEqual({
			problems: [
				'`title` is blank',
				'`alias` is missing',
				'`dateCreated` has no four-digit year from 1000',
			],
		});
	});
});
