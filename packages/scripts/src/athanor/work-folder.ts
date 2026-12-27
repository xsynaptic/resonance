import fs from 'node:fs/promises';
import path from 'node:path';

import { isPathPresent } from '#shared/utils.ts';

// Docker Desktop holds deleted files open, so only emptying them first frees the space
export async function clearWorkFolder(folder: string): Promise<void> {
	if (!(await isPathPresent(folder))) return;

	const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true });

	for (const entry of entries) {
		if (entry.isFile()) await fs.truncate(path.join(entry.parentPath, entry.name));
	}

	await fs.rm(folder, { force: true, recursive: true });
}
