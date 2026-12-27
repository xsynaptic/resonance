import fs from 'node:fs/promises';
import { $ } from 'zx';

export async function ensureSshKeychain(): Promise<void> {
	try {
		await $`ssh-add --apple-load-keychain 2>/dev/null`;
	} catch {
		// Ignore: not on macOS, or no keychain identities
	}
}

export async function isPathPresent(targetPath: string): Promise<boolean> {
	try {
		await fs.access(targetPath);
		return true;
	} catch {
		return false;
	}
}
