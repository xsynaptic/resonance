import { describe, expect, test, vi } from 'vitest';

import {
	createEnv,
	createRequest,
	post,
	rows,
	setUpListens,
	toListenId,
} from '#worker/listening-test-utils.ts';
import { handleListenReport } from '#worker/listening.ts';

// SHA-256 of `test-salt2026-09-16198.51.100.7`, computed outside this suite
const visitorDigest = 'bade776ed2907f3ebec617354fb7d45cf1d516c5dd62ff301aa8dba33b06df37';
// SHA-256 of `test-salt2026-09-162001:db8:a:b::/64`, computed outside this suite
const visitorDigestIpv6 = 'ec35f597a3e92bae7ef08a1d4d73b11fec712432e1b5a09ae39e80ef1358a800';

setUpListens();

async function fillDailyCap(overrides: Record<string, string | undefined> = {}): Promise<void> {
	for (let index = 0; index < 100; index += 1) {
		await post({ heardSeconds: 60, listenId: toListenId(index), trackId: 'voyager' }, overrides);
	}

	expect(rows()).toHaveLength(100);
}

const listenId = toListenId(1);

describe('handleListenReport', () => {
	test('a same-origin report opens one listen, back-dated by the seconds it carries', async () => {
		const response = await post({ heardSeconds: 300, listenId, trackId: 'voyager' });
		const [row] = rows();

		expect(response.status).toBe(204);
		expect(row?.mix_id).toBe('voyager');
		expect(row?.heard_seconds).toBe(300);
		expect(row?.started_at).toBe(new Date(Date.now() - 300_000).toISOString());
		expect(row?.updated_at).toBe(new Date().toISOString());
		expect(row?.day).toBe('2026-09-16');
	});

	test('the row keeps the larger total, capped by how long the listen has been open', async () => {
		await post({ heardSeconds: 300, listenId, trackId: 'voyager' });

		vi.advanceTimersByTime(300_000);
		await post({ heardSeconds: 600, listenId, trackId: 'voyager' });

		expect(rows()[0]?.heard_seconds).toBe(600);

		await post({ heardSeconds: 600, listenId, trackId: 'voyager' });

		expect(rows()[0]?.heard_seconds).toBe(600);

		vi.advanceTimersByTime(10_000);
		await post({ heardSeconds: 5000, listenId, trackId: 'voyager' });

		expect(rows()[0]?.heard_seconds).toBe(670);

		await post({ heardSeconds: 300, listenId, trackId: 'voyager' });

		expect(rows()[0]?.heard_seconds).toBe(670);
	});

	test('a first report under 30 s writes nothing, and an enormous one starts clipped', async () => {
		await post({ heardSeconds: 20, listenId, trackId: 'voyager' });

		expect(rows()).toHaveLength(0);

		await post({ heardSeconds: 86_400, listenId, trackId: 'voyager' });

		expect(rows()[0]?.heard_seconds).toBe(360);
	});

	test('a track shorter than 30 s opens on all but its last second, and a long one still needs 30', async () => {
		await post({ durationSeconds: 10, heardSeconds: 8, listenId, trackId: 'voyager' });

		expect(rows()).toHaveLength(0);

		await post({ durationSeconds: 10, heardSeconds: 9, listenId, trackId: 'voyager' });

		expect(rows()[0]?.heard_seconds).toBe(9);

		await post({
			durationSeconds: 3600,
			heardSeconds: 29,
			listenId: toListenId(2),
			trackId: 'voyager',
		});

		expect(rows()).toHaveLength(1);
	});

	test('the 101st new listen of a day writes nothing, all on one mix, while the first still updates', async () => {
		await fillDailyCap();

		await post({ heardSeconds: 60, listenId: toListenId(100), trackId: 'voyager' });

		expect(rows()).toHaveLength(100);

		vi.advanceTimersByTime(120_000);
		await post({ heardSeconds: 120, listenId: toListenId(0), trackId: 'voyager' });

		const first = rows().find((row) => row.id === toListenId(0));

		expect(first?.heard_seconds).toBe(120);
	});

	test('changing the user agent does not reset the daily cap', async () => {
		for (let index = 0; index <= 100; index += 1) {
			await post(
				{ heardSeconds: 60, listenId: toListenId(index), trackId: 'voyager' },
				{ 'user-agent': `test-agent-${String(index)}` },
			);
		}

		expect(rows()).toHaveLength(100);
		expect(rows().some((row) => row.id === toListenId(100))).toBe(false);
	});

	test('addresses in one IPv6 /64 share the daily cap, and another /64 has its own', async () => {
		await fillDailyCap({ 'cf-connecting-ip': '2001:db8:a:b:1111:2222:3333:4444' });

		const report = { heardSeconds: 60, listenId: toListenId(100), trackId: 'voyager' };

		await post(report, { 'cf-connecting-ip': '2001:db8:a:b::9' });

		expect(rows()).toHaveLength(100);

		await post(report, { 'cf-connecting-ip': '2001:db8:a:c::9' });

		expect(rows()).toHaveLength(101);
	});

	test('a listen id cannot move to another mix, and survives a change of network', async () => {
		await post({ heardSeconds: 300, listenId, trackId: 'voyager' });
		vi.advanceTimersByTime(60_000);

		await post({ heardSeconds: 600, listenId, trackId: 'uroboros' });

		expect(rows()).toHaveLength(1);
		expect(rows()[0]?.heard_seconds).toBe(300);

		await post(
			{ heardSeconds: 360, listenId, trackId: 'voyager' },
			{ 'cf-connecting-ip': '203.0.113.9' },
		);

		expect(rows()[0]?.heard_seconds).toBe(360);
	});

	test('anything but a same-origin beacon with a client IP writes nothing', async () => {
		const report = { heardSeconds: 300, listenId, trackId: 'voyager' };

		for (const overrides of [
			{ 'sec-fetch-site': undefined },
			{ 'sec-fetch-site': 'cross-site' },
			{ 'cf-connecting-ip': undefined },
		]) {
			const response = await post(report, overrides);

			expect(response.status).toBe(204);
		}

		expect(rows()).toHaveLength(0);
	});

	test('a missing, malformed or oversized content-length is refused with the body unread', async () => {
		const report = { heardSeconds: 300, listenId, trackId: 'voyager' };

		for (const contentLength of [undefined, '', 'abc', '-1', '1e2', '12.5', '1025']) {
			const request = createRequest(report, { 'content-length': contentLength });
			const response = await handleListenReport(request, createEnv());

			expect(response.status).toBe(204);
			expect(request.bodyUsed).toBe(false);
		}

		expect(rows()).toHaveLength(0);

		await post(report, { 'content-length': '1024' });

		expect(rows()).toHaveLength(1);
	});

	test('an oversized body writes nothing, whether or not its content-length admits it', async () => {
		const body =
			JSON.stringify({ heardSeconds: 300, listenId, trackId: 'voyager' }) + ' '.repeat(1024);

		for (const overrides of [{}, { 'content-length': '100' }]) {
			const response = await post(body, overrides);

			expect(response.status).toBe(204);
		}

		expect(rows()).toHaveLength(0);
	});

	test('a malformed or padded body writes nothing', async () => {
		const bodies = [
			'{',
			JSON.stringify({ extra: 1, heardSeconds: 300, listenId, trackId: 'voyager' }),
		];

		for (const body of bodies) {
			const response = await post(body);

			expect(response.status).toBe(204);
		}

		expect(rows()).toHaveLength(0);
	});

	test('the visitor is a digest of the salt, the day and the client address, an IPv6 one by its /64', async () => {
		await post({ heardSeconds: 300, listenId, trackId: 'voyager' });
		await post(
			{ heardSeconds: 300, listenId: toListenId(2), trackId: 'voyager' },
			{ 'cf-connecting-ip': '2001:0DB8:000a:b::9' },
		);

		expect(rows().map((row) => row.visitor)).toEqual([visitorDigest, visitorDigestIpv6]);
	});

	test('a missing salt throws rather than hashing against the literal `undefined`', async () => {
		await expect(
			handleListenReport(
				createRequest({ heardSeconds: 300, listenId, trackId: 'voyager' }),
				createEnv(''),
			),
		).rejects.toThrow('IP_SALT');
	});
});
