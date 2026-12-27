#!/usr/bin/env node
import { loadCommentsConfig, moderateComments } from '@xsynaptic/astro-comments/cli';
import {
	fetchUrl,
	formatError,
	getAstroPaths,
	log,
	runSubprocess,
	withStep,
} from '@xsynaptic/astro-scripts';
import chalk from 'chalk';
import path from 'node:path';
import tls from 'node:tls';

import type { DeployedAudio } from '#deploy/deploy-audio.ts';
import type { DeployConfig } from '#deploy/deploy-config.ts';

import { withAudioLock } from '#audio/audio-lock.ts';
import { getAudioDirectories, getAudioLockPath } from '#audio/audio-paths.ts';
import { deriveAudio } from '#audio/derive-audio.ts';
import { readManifestFiles } from '#audio/manifest.ts';
import { backupIfStale } from '#backup/backup.ts';
import { assertBuiltAudioPresent } from '#deploy/built-audio.ts';
import { deployApp } from '#deploy/deploy-app.ts';
import { deployAudio, reapDerivedAudio } from '#deploy/deploy-audio.ts';
import { pullCommentsForDeploy } from '#deploy/deploy-comments.ts';
import { loadDeployConfig, printDeployConfig } from '#deploy/deploy-config.ts';
import { pullStats } from '#deploy/stats-pull.ts';
import { pullMixcloudStats } from '#platform-stats/mixcloud-stats.ts';
import { pullSoundcloudStats } from '#platform-stats/soundcloud-stats.ts';
import { runCommand } from '#shared/command.ts';
import { readKey } from '#shared/read-key.ts';
import { pullListens } from '#stats/listens-pull.ts';

interface StepFlags {
	isSkipBuild: boolean;
	isSkipCheck: boolean;
	isSkipSmoke: boolean;
	rootPath: string;
}

interface MediaProbeBatch {
	contentTypePrefix: string;
	names: Array<string>;
	pathPrefix: string;
}

// Matches an entry in UA_BLOCKLIST in deploy/stats/download-stats.py
const probeUserAgent = 'resonance-deploy-probe';

// certbot renews at 30 days, so fewer than this means the renewal timer has been failing for a week
const certificateWarningDays = 21;

async function build({ isSkipBuild, rootPath }: StepFlags): Promise<void> {
	if (isSkipBuild) {
		log.warn('Skipping build');
		return;
	}
	await runSubprocess('Building', ['pnpm', '--silent', '-C', 'packages/scripts', 'build'], {
		cwd: rootPath,
	});
}

// `pnpm build` carries none of the gate, so this is the only type check a deploy runs
// Placed after the pulls so it checks the same content the build will read
async function check({ isSkipBuild, isSkipCheck, rootPath }: StepFlags): Promise<void> {
	if (isSkipBuild || isSkipCheck) {
		log.warn('Skipping checks');
		return;
	}
	await runSubprocess('Checking', ['pnpm', 'check'], { cwd: rootPath });
}

// Let's Encrypt no longer sends expiry mail, so this is the only signal a stalled renewal leaves
async function checkCertificate(config: DeployConfig): Promise<void> {
	const host = new URL(config.filesUrl).hostname;

	await withStep(`Health check: ${host} certificate`, async (step) => {
		try {
			const validTo = await peerCertificateValidTo(host);
			const daysRemaining = Math.floor((Date.parse(validTo) - Date.now()) / 86_400_000);

			if (Number.isNaN(daysRemaining)) {
				throw new TypeError(`Unreadable 'valid_to' on the peer certificate: '${validTo}'`);
			}
			if (daysRemaining < certificateWarningDays) {
				step.warn(
					`Certificate expires in ${String(daysRemaining)} days; check certbot.timer on the box`,
				);
				return;
			}

			log.success(`Certificate OK (${String(daysRemaining)} days remaining)`);
		} catch (error) {
			// Warn-only: an expired certificate already fails the stats pull and the audio probe
			step.warn(`Certificate unread: ${formatError(error)}`);
		}
	});
}

async function healthCheck(
	{ originals, streams, waveforms }: DeployedAudio,
	config: DeployConfig,
): Promise<void> {
	log.step(`Health check: ${config.siteUrl}`);

	const siteResponse = await fetchUrl(config.siteUrl, {
		retry: { limit: 1, retryOnTimeout: true },
		throwHttpErrors: false,
		timeout: 15_000,
	});
	if (!siteResponse.ok) {
		throw new Error(
			`Site health check failed: ${String(siteResponse.status)} ${siteResponse.statusText}`,
		);
	}
	log.success(`Site OK (${String(siteResponse.status)})`);

	await checkCertificate(config);

	if (waveforms.length === 0 && originals.length === 0 && streams.length === 0) {
		log.warn('No audio files to probe; skipping files health check');
		return;
	}

	await probeAll(config, {
		contentTypePrefix: 'audio/',
		names: originals,
		pathPrefix: 'artifacts/',
	});

	// Each is served from its own location block, so probing one proves nothing about the others
	await probeAll(config, {
		contentTypePrefix: 'audio/mp4',
		names: streams,
		pathPrefix: 'stream/',
	});

	// The only check that `gzip off` held: with gzip on, this answers 200 and the panel goes blank
	await probeAll(config, {
		contentTypePrefix: 'application/octet-stream',
		names: waveforms,
		pathPrefix: 'waveform/',
	});
}

function peerCertificateValidTo(host: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const socket = tls.connect({ host, port: 443, servername: host }, () => {
			const validTo = socket.getPeerCertificate().valid_to;

			socket.end();
			resolve(validTo);
		});

		socket.setTimeout(15_000, () => {
			socket.destroy(new Error(`TLS connection to ${host} timed out`));
		});
		socket.on('error', reject);
	});
}

// Stays a GET: nginx answers a HEAD with 200 and no `Content-Range`, defeating the probe
async function probeAll(
	config: DeployConfig,
	{ contentTypePrefix, names, pathPrefix }: MediaProbeBatch,
): Promise<void> {
	for (const name of names) {
		const url = `${config.filesUrl}${pathPrefix}${encodeURIComponent(name)}`;

		log.step(`Health check: ${url}`);

		const response = await fetchUrl(url, {
			headers: { Range: 'bytes=0-1', 'User-Agent': probeUserAgent },
			retry: { limit: 1, retryOnTimeout: true },
			throwHttpErrors: false,
			timeout: 15_000,
		});

		// Cancelled rather than read: a gzip regression answers 200 with the whole file
		await response.body?.cancel();

		if (response.status !== 206) {
			throw new Error(`Range probe expected 206, got ${String(response.status)}: ${url}`);
		}

		// nginx omits Accept-Ranges from a 206, so Content-Range is the proof
		const contentRange = response.headers.get('content-range');
		if (contentRange === null) {
			throw new TypeError(`Range probe returned 206 without a 'Content-Range' header: ${url}`);
		}

		const contentType = response.headers.get('content-type');
		if (!contentType?.startsWith(contentTypePrefix)) {
			throw new Error(
				`Range probe Content-Type is not ${contentTypePrefix}* (got '${String(contentType)}'): ${url}`,
			);
		}

		// A range into encoded bytes is useless to the player even when it answers 206
		const contentEncoding = response.headers.get('content-encoding');
		if (contentEncoding !== null) {
			throw new Error(`Range probe returned Content-Encoding '${contentEncoding}': ${url}`);
		}

		log.success(`${name} OK (206, ${contentRange}, ${contentType})`);
	}
}

function probeSample(uploaded: Array<string>, fallback: Array<string>): Array<string> {
	const names = uploaded.length > 0 ? uploaded : fallback;
	const firstByExtension = new Map<string, string>();

	for (const name of names) {
		const extension = path.extname(name);

		if (!firstByExtension.has(extension)) firstByExtension.set(extension, name);
	}

	return [...firstByExtension.values()];
}

async function promptPendingComments(
	pending: number | undefined,
	{ isDryRun, rootPath }: { isDryRun: boolean; rootPath: string },
): Promise<'continue' | 'quit'> {
	// Nothing to ask about: no pending rows, or no reachable D1 to have counted them
	if (!pending) return 'continue';

	return withStep('Reviewing pending comments', async (step) => {
		const pendingDetail = `${String(pending)} awaiting moderation`;

		// Moderation statuses are one-way: a rehearsal must not spend them, and a non-TTY cannot ask
		if (isDryRun || !process.stdin.isTTY) {
			step.warn(pendingDetail);
			return 'continue';
		}

		log.info(
			`  ${chalk.bold.white('m')} ${chalk.dim('moderate now')}   ${chalk.bold.white('c')} ${chalk.dim('continue')}   ${chalk.bold.white('q')} ${chalk.dim('quit')}`,
		);

		const key = await readKey(['c', 'm', 'q']);

		if (key === undefined || key === 'q') {
			step.skip('deploy stopped');
			return 'quit';
		}

		if (key === 'm') {
			const tally = await moderateComments(await loadCommentsConfig(rootPath), 'remote');

			// Quitting the queue breaks out untallied, so measure what was decided, not what was skipped
			if (tally.approved + tally.rejected + tally.spam === pending) return 'continue';
		}

		step.warn(pendingDetail);
		return 'continue';
	});
}

// Soft-fail by design: fresh counts are nice, a deploy blocked on them is not
async function pullSoftSteps(
	config: DeployConfig,
	{ isDryRun, rootPath }: { isDryRun: boolean; rootPath: string },
): Promise<void> {
	await pullStats({ config, dryRun: isDryRun, rootPath });
	await pullMixcloudStats({ dryRun: isDryRun, rootPath });
	await pullSoundcloudStats({ dryRun: isDryRun, rootPath });
	await pullListens({ dryRun: isDryRun, rootPath });
	await backupIfStale({ dryRun: isDryRun, rootPath });
}

// Runs in a dry run too, since it reads the build and touches nothing remote
async function smoke({ isSkipSmoke, rootPath }: StepFlags): Promise<void> {
	if (isSkipSmoke) {
		log.warn('Skipping smoke suite');
		return;
	}
	await runSubprocess('Running the smoke suite', ['pnpm', 'test-e2e-smoke'], { cwd: rootPath });
}

async function verifyLive(
	config: DeployConfig,
	{
		isDryRun,
		rootPath,
		uploaded,
	}: {
		isDryRun: boolean;
		rootPath: string;
		uploaded: DeployedAudio;
	},
): Promise<void> {
	await withStep('Checking the live site', async (step) => {
		if (isDryRun) {
			step.skip('dry run');
			return;
		}

		const manifest = await readManifestFiles(rootPath);

		// Prefers what this run uploaded; a no-op run falls back to whatever the manifest names
		await healthCheck(
			{
				originals: probeSample(uploaded.originals, manifest.originals),
				streams: probeSample(uploaded.streams, manifest.streams),
				waveforms: probeSample(uploaded.waveforms, manifest.waveforms),
			},
			config,
		);
	});
}

// The build lets a broken id through as unlinked text or a dropped item, so this is the only gate
async function validate({ rootPath }: StepFlags): Promise<void> {
	await runSubprocess('Syncing content', ['pnpm', 'exec', 'astro', 'sync'], { cwd: rootPath });
	await runSubprocess(
		'Validating content',
		['pnpm', '--silent', '-C', 'packages/scripts', 'validate-content'],
		{ cwd: rootPath },
	);
}

async function deploy(
	config: DeployConfig,
	{ flags, isDryRun, signal }: { flags: StepFlags; isDryRun: boolean; signal: AbortSignal },
): Promise<void> {
	const { rootPath } = flags;

	await deriveAudio({ dryRun: isDryRun, rootPath, signal });

	await pullSoftSteps(config, { isDryRun, rootPath });

	const pending = await pullCommentsForDeploy(await loadCommentsConfig(rootPath));

	// Before the build, so comments moderated here reach this deploy
	if ((await promptPendingComments(pending, { isDryRun, rootPath })) === 'quit') return;

	await validate(flags);
	await check(flags);
	await build(flags);
	await smoke(flags);

	const { clientDir } = await getAstroPaths();

	await assertBuiltAudioPresent(clientDir, getAudioDirectories(rootPath));

	// New pages must not go live before their files
	const uploaded = await deployAudio({ config, dryRun: isDryRun, rootPath });
	await deployApp({ dryRun: isDryRun, rootPath });

	// Until now the live pages named the files this deletes
	await reapDerivedAudio({ config, dryRun: isDryRun, rootPath });

	await verifyLive(config, { isDryRun, rootPath, uploaded });

	log.success('Deploy complete');
}

await runCommand({
	name: 'deploy-site',
	options: {
		'dry-run': {
			default: false,
			description: 'Run every local step; rsync, ssh and wrangler only report what they would do',
			type: 'boolean',
		},
		'skip-build': {
			default: false,
			description: 'Deploy the existing dist; also skips the checks',
			type: 'boolean',
		},
		'skip-check': { default: false, description: 'Skip `pnpm check`', type: 'boolean' },
		'skip-smoke': { default: false, description: 'Skip the E2E smoke suite', type: 'boolean' },
	},
	async run({ rootPath, signal, values }) {
		const isDryRun = values['dry-run'];
		const flags: StepFlags = {
			isSkipBuild: values['skip-build'],
			isSkipCheck: values['skip-check'],
			isSkipSmoke: values['skip-smoke'],
			rootPath,
		};
		const config = loadDeployConfig();

		printDeployConfig(config);

		await withAudioLock(getAudioLockPath(rootPath), () =>
			deploy(config, { flags, isDryRun, signal }),
		);
	},
	summary: 'Derive audio, pull stats and comments, gate, build, then ship audio and the site',
	title: 'Deploy site',
});
