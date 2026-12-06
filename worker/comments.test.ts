/* eslint-disable unicorn/no-null -- D1 answers and takes `null`, so the binding over SQLite must too */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { t } from '#lib/i18n/i18n-strings.ts';
import { handleComment } from '#worker/comments.ts';

type Binding = Array<null | number | string>;

// A `URL` here would be the Workers one, which Node's `readFileSync` does not accept
const migration = readFileSync(
	path.join(import.meta.dirname, '../migrations/comments/0001-comments.sql'),
	'utf8',
);

const schema = readFileSync(
	createRequire(import.meta.url).resolve('@xsynaptic/astro-comments/migrations/0000-initial.sql'),
	'utf8',
);

const legacyRow = `INSERT INTO comments (id, thread, parent_id, author, email_hash, body, status, source, created_at)
VALUES (?, ?, ?, 'Reader', 'a-hash', 'An old comment.', ?, 'wordpress', '2020-01-01T00:00:00.000Z')`;

let database: DatabaseSync;

beforeEach(() => {
	database = new DatabaseSync(':memory:');
});

afterEach(() => {
	database.close();
	vi.restoreAllMocks();
});

function migrate(legacyRows: Array<Binding> = []): void {
	database.exec(migration);

	for (const row of legacyRows) database.prepare(legacyRow).run(...row);
}

function createBinding() {
	return {
		prepare: (sql: string) => {
			const statement = database.prepare(sql);

			return {
				bind: (...values: Binding) => ({
					first: () => Promise.resolve(statement.get(...values) ?? null),
					run: () => Promise.resolve(statement.run(...values)),
				}),
			};
		},
	};
}

const registry = {
	'mixes/old-slug': { path: '/mixes/voyager/' },
	'mixes/voyager': { path: '/mixes/voyager/' },
	'posts/a-post': { path: '/a-post/' },
};

function createEnv(): Env {
	return {
		ASSETS: {
			fetch: (input: URL) =>
				Promise.resolve(
					input.pathname === '/comment-threads.json'
						? Response.json(registry)
						: new Response(undefined, { status: 404 }),
				),
		},
		DB: createBinding(),
		IP_SALT: 'test-salt',
		TURNSTILE_SECRET_KEY: 'secret',
	} as unknown as Env;
}

function makeRequest(fields: Record<string, string>): Request {
	const body = new URLSearchParams({
		author: 'Reader',
		body: 'A comment worth keeping.',
		'cf-turnstile-response': 'token',
		fillTimeMs: '5000',
		...fields,
	}).toString();

	return new Request('https://example.test/api/comments', {
		body,
		headers: {
			'CF-Connecting-IP': '203.0.113.7',
			'content-length': String(new TextEncoder().encode(body).length),
			'content-type': 'application/x-www-form-urlencoded',
		},
		method: 'POST',
	});
}

function stubSiteverify(isVerified: boolean, hostname = 'djbasilisk.com') {
	return vi
		.spyOn(globalThis, 'fetch')
		.mockImplementation(() => Promise.resolve(Response.json({ hostname, success: isVerified })));
}

test("builds the installed package's table and indexes, so a package bump that changes them fails here", () => {
	migrate();

	const fresh = new DatabaseSync(':memory:');
	const tableSql = `SELECT type, name, sql FROM sqlite_master WHERE tbl_name = 'comments' ORDER BY name`;

	fresh.exec(schema);

	expect(database.prepare(tableSql).all()).toEqual(fresh.prepare(tableSql).all());

	fresh.close();
});

describe('handleComment', () => {
	test('accepts a comment on each thread the registry holds', async () => {
		stubSiteverify(true);
		migrate();

		const env = createEnv();
		const post = await handleComment(makeRequest({ thread: 'posts/a-post' }), env);
		const mix = await handleComment(makeRequest({ thread: 'mixes/voyager' }), env);

		expect(post.status).toBe(201);
		expect(mix.status).toBe(201);
	});

	test('refuses a thread the registry does not hold, reading the registry once', async () => {
		migrate();

		const env = createEnv();
		const assets = vi.spyOn(env.ASSETS, 'fetch');
		const about = await handleComment(makeRequest({ thread: 'pages/about' }), env);
		const missing = await handleComment(makeRequest({ thread: 'mixes/no-such-mix' }), env);

		expect(about.status).toBe(400);
		await expect(about.json()).resolves.toEqual({ message: t('comments.error.entryMissing') });
		expect(missing.status).toBe(400);
		expect(assets).toHaveBeenCalledOnce();
	});

	test('accepts a reply to a comment written before the rename', async () => {
		stubSiteverify(true);
		migrate([['wp-1', 'mixes/old-slug', null, 'approved']]);

		const response = await handleComment(
			makeRequest({ parentId: 'wp-1', thread: 'mixes/voyager' }),
			createEnv(),
		);

		expect(response.status).toBe(201);
		expect(
			database.prepare(`SELECT thread, parent_id FROM comments WHERE source = 'web'`).get(),
		).toEqual({ parent_id: 'wp-1', thread: 'mixes/voyager' });
	});

	test('stores an accepted reply under its thread with the salted IP hash', async () => {
		stubSiteverify(true);
		migrate([['wp-1', 'mixes/voyager', null, 'approved']]);

		const response = await handleComment(
			makeRequest({ parentId: 'wp-1', thread: 'mixes/voyager' }),
			createEnv(),
		);

		expect(response.status).toBe(201);
		expect(
			database
				.prepare(`SELECT thread, parent_id, ip_hash FROM comments WHERE source = 'web'`)
				.get(),
		).toEqual({
			ip_hash: 'c73444b80046bb2a92443cb729729d63ccd35a41c85e822a6557d6fc277cc93d',
			parent_id: 'wp-1',
			thread: 'mixes/voyager',
		});
	});

	test('sends the token, the secret and the client IP to siteverify', async () => {
		const siteverify = stubSiteverify(true);

		migrate();

		await handleComment(makeRequest({ thread: 'mixes/voyager' }), createEnv());

		const [url, init] = siteverify.mock.calls[0] ?? [];
		const sent = init?.body as FormData;

		expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
		expect(sent.get('secret')).toBe('secret');
		expect(sent.get('response')).toBe('token');
		expect(sent.get('remoteip')).toBe('203.0.113.7');
	});

	test('answers a siteverify outage as a server error, not a failed challenge', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(undefined, { status: 503 }));
		vi.spyOn(console, 'error').mockImplementation(vi.fn());
		migrate();

		const response = await handleComment(makeRequest({ thread: 'mixes/voyager' }), createEnv());

		expect(response.status).toBe(500);
		await expect(response.json()).resolves.toEqual({ message: t('comments.error.unexpected') });
	});

	test('answers a failed challenge with the site copy', async () => {
		stubSiteverify(false);
		migrate();

		const response = await handleComment(makeRequest({ thread: 'mixes/voyager' }), createEnv());

		expect(response.status).toBe(403);
		await expect(response.json()).resolves.toEqual({ message: t('comments.error.challenge') });
		expect(database.prepare('SELECT COUNT(*) AS count FROM comments').get()).toEqual({ count: 0 });
	});

	test('refuses a token solved on another host', async () => {
		stubSiteverify(true, 'elsewhere.example');
		migrate();

		const response = await handleComment(makeRequest({ thread: 'mixes/voyager' }), createEnv());

		expect(response.status).toBe(403);
		expect(database.prepare('SELECT COUNT(*) AS count FROM comments').get()).toEqual({ count: 0 });
	});
});
