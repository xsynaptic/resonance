import type { ThreadEntry } from '@xsynaptic/astro-comments';
import type { CommentNode } from '@xsynaptic/astro-comments/render';

import { buildThread } from '@xsynaptic/astro-comments/render';

import { getCommentCatalog } from '#lib/comments/comments-snapshot.ts';

export type CommentsCollection = 'mixes' | 'posts' | 'reviews';

export interface EntryComments {
	count: number;
	thread: Array<CommentNode>;
}

export async function getEntryComments(threadEntry: ThreadEntry): Promise<EntryComments> {
	const catalog = await getCommentCatalog();
	const comments = catalog.forEntry(threadEntry);

	return { count: comments.length, thread: buildThread(comments) };
}

export function toThreadKey(collection: CommentsCollection, entryId: string): string {
	return `${collection}/${entryId}`;
}
