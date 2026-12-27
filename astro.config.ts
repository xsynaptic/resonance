import { satteri } from '@astrojs/markdown-satteri';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import buildLogger from '@xsynaptic/astro-build-logger';
import fontDevtools from '@xsynaptic/astro-font-devtools';
import imagePipeline from '@xsynaptic/astro-image-pipeline';
import pagefind from '@xsynaptic/astro-pagefind';
import { sitemapLastmod } from '@xsynaptic/astro-sitemap-lastmod';
import { autoImport } from '@xsynaptic/satteri-auto-import';
import { imgGroupSatteriPlugin } from '@xsynaptic/satteri-img-group';
import { imageCachePath, sitemapLastmodPath } from '@xsynaptic/shared/constants';
import { getUrlPathIndexing } from '@xsynaptic/shared/sitemap';
import { defineConfig, envField, fontProviders } from 'astro/config';

import devAudio from './config/audio-integration.ts';
import { cssTarget } from './config/css-target.ts';
import devInventory from './config/inventory-integration.ts';
import { shikiTheme } from './config/shiki-theme.ts';

// `astro:env` is unavailable while the config evaluates, hence `process.env`
const siteUrl = process.env.DEPLOY_SITE_URL ?? 'https://djbasilisk.com/';

const lastmod = sitemapLastmod({ filePath: sitemapLastmodPath });

export default defineConfig({
	cacheDir: './.astro/',
	devToolbar: { enabled: false },
	env: {
		schema: {
			CONTENT_DATA_PATH: envField.string({
				access: 'public',
				context: 'server',
				default: 'packages/content',
			}),
			FILES_URL: envField.string({
				access: 'public',
				context: 'server',
				default: 'https://files.djbasilisk.com/',
			}),
			LISTENING_TIME_ENABLED: envField.boolean({
				access: 'public',
				context: 'server',
				default: false,
			}),
			OG_BASE_URL: envField.string({ access: 'public', context: 'server', optional: true }),
			TURNSTILE_SITE_KEY: envField.string({ access: 'public', context: 'server' }),
			UMAMI_DOMAIN: envField.string({ access: 'public', context: 'client', optional: true }),
			UMAMI_ID: envField.string({ access: 'public', context: 'client', optional: true }),
		},
	},
	experimental: {
		contentIntellisense: true,
	},
	fonts: [
		{
			cssVariable: '--font-archivo',
			name: 'Archivo',
			provider: fontProviders.google(),
			styles: ['normal', 'italic'],
			weights: ['400 700'],
		},
		{
			cssVariable: '--font-fira-sans',
			name: 'Fira Sans',
			provider: fontProviders.fontsource(),
			styles: ['normal', 'italic'],
			weights: [400, 600, 700],
		},
	],
	image: {
		breakpoints: [450, 600, 900, 1200, 1800],
		layout: 'constrained',
		responsiveStyles: true,
		service: {
			config: { webp: { effort: 6, quality: 82 } },
			entrypoint: 'astro/assets/services/sharp',
		},
	},
	integrations: [
		mdx(),
		sitemap({
			filter: (page) => getUrlPathIndexing(new URL(page).pathname).index,
			serialize: lastmod.serialize,
		}),
		lastmod.integration,
		fontDevtools({ providers: ['fontsource'] }),
		imagePipeline({
			mediaPath: `${process.env.CONTENT_DATA_PATH ?? 'packages/content'}/media`,
			placeholders: { blur: 3, pixels: 1024, saturation: 1.2, webp: { quality: 25 } },
			storePath: imageCachePath,
		}),
		pagefind(),
		buildLogger(),
		devAudio(),
		devInventory(),
	],
	markdown: {
		processor: satteri({
			mdastPlugins: [
				autoImport({
					imports: [
						{
							'./src/components/embed/embed-mixcloud.astro': [['default', 'Mixcloud']],
							'./src/components/embed/embed-soundcloud.astro': [['default', 'Soundcloud']],
							'./src/components/mdx/embed-youtube.astro': [['default', 'YouTube']],
							'./src/components/mdx/img-group.astro': [['default', 'ImgGroup']],
							'./src/components/mdx/img.astro': [['default', 'Img']],
							'./src/components/mdx/link.astro': [['default', 'Link']],
							'./src/components/mdx/more.astro': [['default', 'More']],
							'./src/components/mdx/quotation.astro': [['default', 'Quotation']],
							'./src/components/mdx/selections.astro': [['default', 'Selections']],
							'./src/components/mdx/track-list.astro': [['default', 'TrackList']],
						},
					],
				}),
				imgGroupSatteriPlugin({
					contexts: { grid: {} },
					defaultContext: 'grid',
					layouts: [],
				}),
			],
		}),
		shikiConfig: { theme: shikiTheme },
	},
	site: import.meta.env.PROD ? siteUrl : 'http://localhost:4321/',
	vite: {
		build: {
			assetsInlineLimit: 1024,
			// Astro sets `target: 'esnext'`, which `cssTarget` inherits, so Lightning CSS would add no prefixes
			cssTarget,
		},
		environments: {
			client: {
				build: {
					rolldownOptions: {
						output: {
							entryFileNames: ({ name }) =>
								`_astro/${name.replace('_astro_type_script_index_0_lang', '')}.[hash].js`,
						},
					},
				},
			},
		},
		plugins: [tailwindcss()],
		server: {
			watch: {
				ignored: ['./*.md', './astro-build.jsonl', '**/temp/**'],
			},
		},
	},
});
