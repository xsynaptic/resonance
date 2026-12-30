import { z } from 'zod';

import { sha256 } from '#worker/sha256.ts';

// A total is idempotent, so the body stays small enough that anything longer is not one of ours
const maximumBodyCharacters = 1024;

const reportSchema = z.strictObject({
	durationSeconds: z.number().int().min(0).max(86_400).optional(),
	heardSeconds: z.number().int().min(1).max(86_400),
	listenId: z.uuid(),
	trackId: z
		.string()
		.max(200)
		.regex(/^[a-z0-9-]+$/),
});

const minimumSeconds = 30;

type Report = z.infer<typeof reportSchema>;

// The update reads `?5` rather than `excluded.heard_seconds`, which holds the value clipped to 360 for an
// insert and would cap every listen there
const upsertListen = `
INSERT INTO listens (id, mix_id, day, started_at, updated_at, heard_seconds, visitor)
SELECT ?1, ?2, ?3, ?8, ?4, MIN(?5, 360), ?6
WHERE (?5 >= ?7 AND (SELECT COUNT(*) FROM listens WHERE visitor = ?6 AND day = ?3) < 100)
   OR EXISTS (SELECT 1 FROM listens WHERE id = ?1)
ON CONFLICT (id) DO UPDATE SET
  heard_seconds = MAX(heard_seconds, MIN(?5, unixepoch(excluded.updated_at) - unixepoch(started_at) + 60)),
  updated_at    = excluded.updated_at
WHERE listens.mix_id = excluded.mix_id`;

// Every outcome answers 204: a beacon has no reader for an error, and a probe learns nothing from one
export async function handleListenReport(request: Request, env: Env): Promise<Response> {
	// A falsy salt hashes every visitor against the literal string `undefined`, which is brute-forceable
	if (!env.IP_SALT) throw new Error('IP_SALT is not set');

	if (request.headers.get('sec-fetch-site') !== 'same-origin') return noContent();

	if (!isBodyLengthAllowed(request.headers.get('content-length'))) return noContent();

	const body = await request.text();

	if (body.length > maximumBodyCharacters) return noContent();

	const report = readReport(body);

	if (!report) return noContent();

	const remoteIp = request.headers.get('CF-Connecting-IP');

	if (!remoteIp) return noContent();

	const now = new Date();
	const day = now.toISOString().slice(0, 10);
	const startedAt = new Date(now.getTime() - Math.min(report.heardSeconds, 360) * 1000);
	// The day is mixed in so a visitor's digest changes daily; only the daily cap reads it
	const visitor = await sha256(`${env.IP_SALT}${day}${getVisitorKey(remoteIp)}`);

	await env.STATS.prepare(upsertListen)
		.bind(
			report.listenId,
			report.trackId,
			day,
			now.toISOString(),
			report.heardSeconds,
			visitor,
			openingSeconds(report.durationSeconds),
			startedAt.toISOString(),
		)
		.run();

	return noContent();
}

// One IPv6 visitor usually controls a whole /64, so counting single addresses would let them step around the daily cap
function getVisitorKey(ip: string): string {
	if (!ip.includes(':')) return ip;

	if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1);

	const [head = '', tail = ''] = ip.split('::', 2);
	const headGroups = head === '' ? [] : head.split(':');
	const tailGroups = tail !== '' && ip.includes('::') ? tail.split(':') : [];
	const missing = 8 - headGroups.length - tailGroups.length;
	const groups = [...headGroups, ...Array.from({ length: missing }, () => '0'), ...tailGroups];

	return `${groups
		.slice(0, 4)
		.map((group) => group.toLowerCase().replace(/^0+(?=.)/u, ''))
		.join(':')}::/64`;
}

function isBodyLengthAllowed(contentLength: null | string): boolean {
	if (contentLength === null || !/^\d+$/.test(contentLength)) return false;

	return Number(contentLength) <= maximumBodyCharacters;
}

// The rule plazmoid-stats reports by; the duration is the client's claim, and the daily cap bounds what a forged one buys
function openingSeconds(durationSeconds: number | undefined): number {
	if (durationSeconds === undefined) return minimumSeconds;

	return Math.min(minimumSeconds, durationSeconds - 1);
}

function noContent(): Response {
	return new Response(undefined, { status: 204 });
}

function readReport(body: string): Report | undefined {
	try {
		const parsed = reportSchema.safeParse(JSON.parse(body));

		return parsed.success ? parsed.data : undefined;
	} catch {
		return undefined;
	}
}
