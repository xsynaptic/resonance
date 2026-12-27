import { UserError } from '@xsynaptic/astro-scripts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const waitMs = 1000;

export async function withAudioLock<Result>(
	lockPath: string,
	task: () => Promise<Result>,
): Promise<Result> {
	await fs.mkdir(path.dirname(lockPath), { recursive: true });

	// An SQLite lock is released even when the process is killed, which a lock file is not
	const database = new DatabaseSync(lockPath, { timeout: waitMs });

	try {
		lock(database);

		return await task();
	} finally {
		database.close();
	}
}

function lock(database: DatabaseSync): void {
	try {
		database.exec('BEGIN EXCLUSIVE');
	} catch (error) {
		throw new UserError('Another audio run is in progress', { cause: error });
	}
}
