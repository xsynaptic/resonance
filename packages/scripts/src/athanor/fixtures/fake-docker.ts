import fs from 'node:fs';
import path from 'node:path';

import { readDerivedStream, readIngestManifest, toolRecipes } from '#athanor/athanor-manifests.ts';

const directory = process.env.FAKE_DOCKER_PATH ?? '';
const args = process.argv.slice(2);

fs.appendFileSync(path.join(directory, 'calls.jsonl'), `${JSON.stringify(args)}\n`);

function readFixture(name: string): string {
	return fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');
}

function toHostPath(containerPath: string): string {
	const mount = args.find((arg) => arg.endsWith(':/work')) ?? '';

	return path.join(mount.slice(0, -':/work'.length), path.relative('/work', containerPath));
}

function writeOutputs(
	manifestText: string,
	{ bytes, name }: { bytes: number; name: string },
): void {
	const out = toHostPath(args.at(-1) ?? '');

	fs.mkdirSync(out, { recursive: true });
	fs.writeFileSync(path.join(out, 'manifest.json'), manifestText);
	fs.writeFileSync(path.join(out, name), Buffer.alloc(bytes));
}

function writeIngest(): void {
	const text = readFixture('ingest-accepted.json');
	const manifest = readIngestManifest(text);

	if (manifest.outcome === 'accepted') writeOutputs(text, manifest.measurements.waveform.file);
}

if (args[0] === 'ps') {
	const file = path.join(directory, 'containers');

	if (fs.existsSync(file)) process.stdout.write(fs.readFileSync(file, 'utf8'));
} else if (args.includes('recipes')) {
	process.stdout.write(JSON.stringify({ ...toolRecipes, stream: { '128': toolRecipes.stream } }));
} else if (args.includes('derive')) {
	const text = readFixture('derive-stream.json');

	writeOutputs(text, readDerivedStream(text).file);
} else if (args.includes('ingest')) {
	const source = args.find((arg) => arg.startsWith('/audio/')) ?? '';

	if (source.includes('Fault')) process.exitCode = 70;
	else if (source.includes('Killed')) process.exitCode = 137;
	else if (source.includes('Bug')) process.exitCode = 64;
	// Outlasts the 5 second test timeout, then exits by itself if an interrupted test never kills it
	else if (source.includes('Slow')) setTimeout(Date.now, 30_000);
	else writeIngest();
}
