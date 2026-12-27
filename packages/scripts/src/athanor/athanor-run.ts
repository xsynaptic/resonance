import { formatError, log } from '@xsynaptic/astro-scripts';
import fs from 'node:fs/promises';

import type { AthanorTool } from '#athanor/athanor-tool.ts';

import {
	assertToolRecipes,
	createAthanorTool,
	createDockerRunner,
	removeContainers,
} from '#athanor/athanor-tool.ts';
import { clearWorkFolder } from '#athanor/work-folder.ts';

export interface AthanorRun {
	signal: AbortSignal;
	stop: (reason: unknown) => void;
	tool: AthanorTool;
}

export async function withAthanor(
	{ audioPath, signal, workPath }: { audioPath: string; signal: AbortSignal; workPath: string },
	task: (run: AthanorRun) => Promise<void>,
): Promise<void> {
	const fault = new AbortController();
	const stopSignal = AbortSignal.any([signal, fault.signal]);
	const runDocker = createDockerRunner(stopSignal);

	await assertToolRecipes(runDocker);
	await removeContainers();
	await clearWorkFolder(workPath);
	await fs.mkdir(workPath, { recursive: true });

	try {
		await task({
			signal: stopSignal,
			stop: (reason) => {
				fault.abort(reason);
			},
			tool: createAthanorTool({ audioPath, runDocker, signal: stopSignal, workPath }),
		});
	} finally {
		// A killed `docker run` client leaves its container running
		if (stopSignal.aborted) await removeContainersOrWarn();

		await clearWorkFolder(workPath);
	}
}

async function removeContainersOrWarn(): Promise<void> {
	try {
		await removeContainers();
	} catch (error) {
		log.warn(`Could not remove this run's containers: ${formatError(error)}`);
	}
}
