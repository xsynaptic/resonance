import { log, UserError } from '@xsynaptic/astro-scripts';
import fs from 'node:fs/promises';
import path from 'node:path';

import type { MixSource } from '#audio/mix-sources.ts';

const audioExtensions = new Set(['.flac', '.mp3']);

export async function validateAudio(mixes: Array<MixSource>, audioPath: string): Promise<void> {
	const referenced = new Set(mixes.flatMap((mix) => mix.files));
	const onDisk = new Set(await fs.readdir(audioPath));
	const missing = [...referenced.difference(onDisk)];
	const orphaned = [...onDisk].filter(
		(file) => audioExtensions.has(path.extname(file).toLowerCase()) && !referenced.has(file),
	);

	if (orphaned.length > 0) {
		log.warn(`Orphaned audio (on disk, unreferenced): ${String(orphaned.length)}`);
		log.detail(orphaned.join('\n'));
	}

	if (missing.length > 0) {
		throw new UserError(`${String(missing.length)} referenced file(s) missing from ${audioPath}`, {
			detail: missing.join('\n'),
		});
	}

	log.success(`Audio validation passed: ${String(referenced.size)} referenced file(s) present`);
}
