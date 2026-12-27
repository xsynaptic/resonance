import type { ContentEntry } from '@xsynaptic/astro-scripts';

import { toReferenceIds } from '#shared/entries.ts';

export interface StreamTags {
	album: string;
	artist: string;
	date: string;
	title: string;
}

export type StreamTagsResult = { problems: Array<string> } | { tags: StreamTags };

export function getArtistNames(artists: Array<ContentEntry>): Map<string, unknown> {
	return new Map(artists.map((artist) => [artist.id, artist.data.title]));
}

export function getStreamTags(
	mix: ContentEntry,
	artistNames: ReadonlyMap<string, unknown>,
): StreamTagsResult {
	const title = readText(mix.data.title, '`title`');
	const artist = readArtist(mix.data.alias, artistNames);
	const date = readYear(mix.data.dateCreated);

	if ('problem' in title || 'problem' in artist || 'problem' in date) {
		return {
			problems: [title, artist, date].flatMap((field) =>
				'problem' in field ? [field.problem] : [],
			),
		};
	}

	return {
		tags: { album: title.value, artist: artist.value, date: date.value, title: title.value },
	};
}

type FieldResult = { problem: string } | { value: string };

function readArtist(alias: unknown, artistNames: ReadonlyMap<string, unknown>): FieldResult {
	const [id] = toReferenceIds(alias);

	if (id === undefined) return { problem: '`alias` is missing' };
	if (!artistNames.has(id)) return { problem: `\`alias\` names an unknown artist, "${id}"` };

	return readText(artistNames.get(id), `\`alias\` artist "${id}" \`title\``);
}

function readText(value: unknown, field: string): FieldResult {
	if (typeof value !== 'string' || value.trim() === '') return { problem: `${field} is blank` };
	if (value.includes('\0')) return { problem: `${field} contains a NUL character` };

	return { value };
}

function readYear(value: unknown): FieldResult {
	const year = value instanceof Date ? value.getUTCFullYear() : NaN;

	if (!(year >= 1000 && year <= 9999)) {
		return { problem: '`dateCreated` has no four-digit year from 1000' };
	}

	return { value: String(year) };
}
