import { createCommentCatalog } from '@xsynaptic/astro-comments/render';
import { readApprovedComments } from '@xsynaptic/astro-comments/snapshot';
import path from 'node:path';
import pMemoize from 'p-memoize';

import commentsConfig from '#astro-comments.config.ts';

// Read once per process, so a fresh pull needs a dev restart
// A build fails without a snapshot; dev warns instead, so a fresh clone still works
export const getCommentCatalog = pMemoize(async () =>
	createCommentCatalog(
		await readApprovedComments(
			{
				directory: path.resolve(commentsConfig.snapshotDirectory),
				store: process.env.COMMENTS_D1_LOCAL === '1' ? 'local' : 'remote',
			},
			{ isRequired: import.meta.env.PROD },
		),
	),
);
