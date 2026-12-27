import path from 'node:path';

import { contentDataPath } from '#shared/content-path.ts';

// Paths are relative to the workspace root; join with findWorkspaceRoot() before use
export const audioSourceDir = `${contentDataPath}/audio`;
export const streamsDir = `${contentDataPath}/streams`;
export const waveformsDir = `${contentDataPath}/waveforms`;

export interface AudioDirectories {
	audioPath: string;
	streamsPath: string;
	waveformsPath: string;
}

export function getAudioDirectories(rootPath: string): AudioDirectories {
	return {
		audioPath: path.join(rootPath, audioSourceDir),
		streamsPath: path.join(rootPath, streamsDir),
		waveformsPath: path.join(rootPath, waveformsDir),
	};
}

// Beside the audio rather than in `.cache`, because worktrees share one content folder
export function getAudioLockPath(rootPath: string): string {
	return path.join(rootPath, contentDataPath, 'node_modules/.cache/audio-lock.sqlite');
}
