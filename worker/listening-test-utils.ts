import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, vi } from 'vitest';

import { handleListenReport } from '#worker/listening.ts';

export interface ListenRow {
	day: string;
	heard_seconds: number;
	id: string;
	mix_id: string;
	started_at: string;
	updated_at: string;
	visitor: string;
}

// A `URL` here would be the Workers one, which Node's `readFileSync` does not accept
const migration = readFileSync(
	path.join(import.meta.dirname, '../migrations/stats/0001-listens.sql'),
	'utf8',
);

const defaultHeaders: Record<string, string> = {
	'cf-connecting-ip': '198.51.100.7',
	'sec-fetch-site': 'same-origin',
};

let database: DatabaseSync;

export function createEnv(salt = 'test-salt'): Env {
	return { IP_SALT: salt, STATS: createStatsBinding() } as unknown as Env;
}

export function createRequest(
	body: unknown,
	overrides: Record<string, string | undefined> = {},
): Request {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	const headers = new Headers(defaultHeaders);

	headers.set('content-length', String(new TextEncoder().encode(text).length));

	for (const [name, value] of Object.entries(overrides)) {
		if (value === undefined) headers.delete(name);
		else headers.set(name, value);
	}

	return new Request('https://example.test/api/listen', {
		body: text,
		headers,
		method: 'POST',
	});
}

function createStatsBinding() {
	return {
		prepare: (sql: string) => {
			const statement = database.prepare(sql);

			return {
				bind: (...values: Array<number | string>) => ({
					all: () => Promise.resolve({ results: statement.all(...values) }),
					first: () => Promise.resolve(statement.get(...values) ?? undefined),
					run: () => {
						const { changes } = statement.run(...values);

						return Promise.resolve({ meta: { rows_written: Number(changes) }, success: true });
					},
				}),
			};
		},
	};
}

export function post(
	body: unknown,
	overrides: Record<string, string | undefined> = {},
): Promise<Response> {
	return handleListenReport(createRequest(body, overrides), createEnv());
}

export function rows(): Array<ListenRow> {
	return database.prepare('SELECT * FROM listens ORDER BY id').all() as unknown as Array<ListenRow>;
}

export function toListenId(index: number): string {
	return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

export function setUpListens(): void {
	beforeEach(() => {
		database = new DatabaseSync(':memory:');
		database.exec(migration);
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-16T12:00:00Z'));
	});

	// `@fast-check/vitest` 0.6.0 skips the hook after its first run and Vitest repeats it after the last
	afterEach(() => {
		vi.useRealTimers();
		if (database.isOpen) database.close();
	});
}
