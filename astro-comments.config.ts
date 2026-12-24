import { d1HttpStore, miniflareD1File } from '@xsynaptic/astro-comments/cloudflare/node';
import { defineCommentsConfig } from '@xsynaptic/astro-comments/config';
import { sqliteFileStore } from '@xsynaptic/astro-comments/sqlite';
import { commentsSnapshotPath } from '@xsynaptic/shared/constants';
import { globSync } from 'node:fs';
import path from 'node:path';

const databaseId = 'fe64fcc6-cdb6-492d-a897-84f5ab6e9af4';

const draftThreads = globSync('packages/content/collections/{mixes,posts,reviews}/**/_*.mdx', {
	cwd: import.meta.dirname,
}).map((file) => `${file.split(path.sep)[3] ?? ''}/${path.basename(file, '.mdx').slice(1)}`);

export default defineCommentsConfig({
	ignoredOrphans: draftThreads,
	owners: { basilisk: [process.env.COMMENTS_OWNER_EMAIL] },
	publishEmailHash: true,
	snapshotDirectory: commentsSnapshotPath,
	stores: {
		local: sqliteFileStore(miniflareD1File({ databaseId, persistTo: '.wrangler/state' })),
		remote: d1HttpStore({
			accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
			apiToken: process.env.CLOUDFLARE_DEPLOY_TOKEN,
			databaseId,
		}),
	},
	threadRegistry: 'dist/comment-threads.json',
});
