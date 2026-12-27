import type { Page, Route } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import type { SitePaths } from '#e2e/site-paths.ts';

import { isDev, routes, streamUrlPattern } from '#e2e/constants.ts';
import { expect, navigateClientSide, test, visit } from '#e2e/test.ts';
import { t } from '#lib/i18n/i18n-strings.ts';

declare global {
	interface Window {
		playerAudios?: Array<HTMLAudioElement>;
	}
}

const decksPerPlayer = 2;

// `monitorPlayback` sums media time in steps of 2s or less, so 30 heard seconds pass in about 8 wall seconds
const fastPlaybackRate = 4;

const heardSecondsMinimum = 30;

test.describe.configure({ timeout: 45_000 });

// The element's own clock, which moves only while audio is really decoding
async function expectAdvancing(page: Page, pastSeconds: number, timeout = 10_000): Promise<void> {
	await expect
		.poll(
			async () => {
				const host = await readHost(page);

				return host.currentTime;
			},
			{ timeout },
		)
		.toBeGreaterThan(pastSeconds);
}

async function expectBarIsPlaying(page: Page): Promise<void> {
	await expect(page.locator('pzm-root')).toHaveCount(1);
	await expect(page.locator('pzm-bar')).toHaveCount(1);

	const host = await readHost(page);

	expect(host.audioCount).toBe(decksPerPlayer);
}

async function observe(page: Page, playbackRate = 1): Promise<void> {
	await page.addInitScript(observeAudio, playbackRate);
}

function observeAudio(playbackRate: number): void {
	const audios: Array<HTMLAudioElement> = [];
	const audioProxy = new Proxy(window.Audio, {
		construct(target, argumentsList: ConstructorParameters<typeof Audio>) {
			const audio = Reflect.construct(target, argumentsList);

			// Loading a resource resets `playbackRate` to `defaultPlaybackRate`, which the engine does after this
			audio.defaultPlaybackRate = playbackRate;
			audio.playbackRate = playbackRate;
			audios.push(audio);

			return audio;
		},
	});

	Object.defineProperties(window, {
		Audio: { value: audioProxy },
		playerAudios: { value: audios },
	});
}

async function playAListenThrough(page: Page, site: SitePaths): Promise<void> {
	await visit(page, site.mixDetail);
	await pressPlay(page);
	await expectAdvancing(page, heardSecondsMinimum + 1, 30_000);

	await page
		.getByRole('region', { name: defaultLabels.nowPlaying })
		.getByRole('button', { exact: true, name: defaultLabels.pause })
		.click();
}

function pressPlay(page: Page): Promise<void> {
	return page.locator('[data-pzm-play-track]').first().click();
}

// An unanswered stream keeps Play busy without a playback error reaching the console guard
async function startLoading(page: Page, site: SitePaths): Promise<void> {
	const heldRequests: Array<Route> = [];

	await page.route(streamUrlPattern, (route) => {
		heldRequests.push(route);
	});
	await visit(page, site.mixDetail);
	await pressPlay(page);
}

function readHost(page: Page) {
	return page.evaluate(() => {
		const audios = window.playerAudios;

		if (!audios) throw new Error('The Audio observer was not installed');

		return {
			audioCount: audios.length,
			currentTime: Math.max(0, ...audios.map((audio) => audio.currentTime)),
		};
	});
}

async function readStylesheetUrl(page: Page): Promise<string> {
	const config = await page
		.locator('[data-pzm-host] script[type="application/json"]')
		.first()
		.textContent();

	if (!config) throw new Error('The player host carries no config');

	return (JSON.parse(config) as { stylesheetUrl: string }).stylesheetUrl;
}

test('playback survives soft navigation', { tag: '@engines' }, async ({ page, site }) => {
	await observe(page);

	const stylesheetUrl = await test.step('a press on the Mix page starts the clock', async () => {
		await visit(page, site.mixDetail);
		await pressPlay(page);
		await expectAdvancing(page, 1);

		return readStylesheetUrl(page);
	});

	await test.step('a second Mix keeps the one bar playing', async () => {
		await page.locator(`a[href="${site.mixDetailNext}"]`).first().click();
		await expect(page.getByRole('heading', { level: 1 })).toContainText(site.mixDetailNextTitle);
		await expectAdvancing(page, 2);
		await expectBarIsPlaying(page);
	});

	await test.step('a page with no payload keeps the bar and its stylesheet', async () => {
		await page
			.getByRole('navigation', { name: t('nav.primary.label') })
			.getByRole('link', { exact: true, name: 'About' })
			.click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('About');
		await expectAdvancing(page, 3);
		await expectBarIsPlaying(page);
		await expect(page.locator(`head link[href="${stylesheetUrl}"]`)).toHaveCount(1);

		// The custom element is `display: contents`; the stylesheet's own box is the div inside it
		const bar = await page.locator('.pzm-bar').boundingBox();

		expect(bar?.height ?? 0).toBeGreaterThan(0);
	});
});

test('playback survives choosing a page', async ({ page, site }) => {
	await observe(page);
	await visit(page, site.mixDetail);
	await pressPlay(page);
	await expectAdvancing(page, 1);
	await navigateClientSide(page, routes.mixesIndex);

	const select = page.getByRole('combobox', { name: t('pagination.selectLabel') });

	await select.dispatchEvent('pointerdown');
	await select.selectOption({ value: routes.mixesIndexPage2 });
	await expect(select.locator('option[selected]')).toHaveAttribute('value', routes.mixesIndexPage2);

	const { currentTime } = await readHost(page);

	await expectAdvancing(page, currentTime + 1);
	await expectBarIsPlaying(page);
});

test('a press plays at once, and the bar waits for its wave strip from the Library', async ({
	page,
	site,
}) => {
	const bar = page.locator('.pzm-bar');
	const held = Promise.withResolvers<undefined>();

	await observe(page);
	await page.route('**/api/player/library.json*', async (route) => {
		await held.promise;
		await route.continue();
	});

	await visit(page, site.mixDetail);
	await pressPlay(page);
	await expectAdvancing(page, 1);
	await expect(page.locator('pzm-root[data-pzm-pending]')).toHaveCount(1);
	await expect(bar).toBeHidden();

	held.resolve(undefined);
	await expect(bar).toBeVisible();
	await expect
		.poll(() => bar.locator('pzm-wavestrip').evaluate((strip) => strip.matches(':state(empty)')))
		.toBe(false);
});

test.describe('under reduced motion', () => {
	test.use({ reducedMotion: 'reduce' });

	test("the site's motion reset leaves Play's loading ring running", async ({ page, site }) => {
		await startLoading(page, site);

		const pulse = page.locator('.pzm-bar .pzm-button-spinner > [data-pzm-essential-motion]');

		await expect(pulse).toHaveCount(1);
		await expect
			.poll(() => pulse.evaluate((element) => getComputedStyle(element).animationIterationCount))
			.toContain('infinite');
	});
});

test('a listen past 30 heard seconds sends one beacon', async ({ listens, page, site }) => {
	test.skip(isDev, 'dev sends no Listen beacons');

	await observe(page, fastPlaybackRate);
	await playAListenThrough(page, site);

	await expect.poll(() => listens.length).toBe(1);
	expect(listens[0]?.trackId).toBe(site.mixDetail.split('/').at(-2));
	expect(listens[0]?.heardSeconds).toBeGreaterThanOrEqual(heardSecondsMinimum);
});
