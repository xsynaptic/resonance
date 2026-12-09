import type { CommentsConfig } from '@xsynaptic/astro-comments/config';

import { pullComments } from '@xsynaptic/astro-comments/cli';
import { D1UnavailableError } from '@xsynaptic/astro-comments/cloudflare/node';
import { readCommentsSnapshot } from '@xsynaptic/astro-comments/snapshot';
import { formatError, log, withStep } from '@xsynaptic/astro-scripts';

// Only an outage keeps the old snapshot; a bad token, id or row fails the deploy
export function pullCommentsForDeploy(config: CommentsConfig): Promise<number | undefined> {
	return withStep('Pulling remote comments', async (step) => {
		try {
			const tally = await pullComments(config, 'remote');

			log.success(`${String(tally.approved)} approved comments`);

			if (tally.pending > 0) log.warn(`${String(tally.pending)} pending`);

			return tally.pending;
		} catch (error) {
			if (!(error instanceof D1UnavailableError)) throw error;

			step.warn(await describeStaleSnapshot(config, error));
			return;
		}
	});
}

// Warn only: the build fails on its own when there is no snapshot to read
async function describeStaleSnapshot(config: CommentsConfig, error: unknown): Promise<string> {
	try {
		const snapshot = await readCommentsSnapshot({
			directory: config.snapshotDirectory,
			store: 'remote',
		});

		return `D1 is unreachable (${formatError(error)}); building from the snapshot pulled at ${snapshot.pulledAt}`;
	} catch (snapshotError) {
		return `D1 is unreachable (${formatError(error)}); ${formatError(snapshotError)}`;
	}
}
