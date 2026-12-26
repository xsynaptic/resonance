# Resonance

An Astro 7 port of [djbasilisk.com](https://djbasilisk.com), a DJ and electronic music site that used to run on WordPress. When you're unsure how to structure something, copy the pattern from [spectralcodex](https://github.com/xsynaptic/spectralcodex). The `@xsynaptic/*` packages come from [astro-lab](https://github.com/xsynaptic/astro-lab) via npm.

Read `.claude/glossary.md` before naming anything or writing user-facing copy; its vocabulary is binding.

Add a line to this file only if it changes what an agent does.

## Documents under `.claude/`

Documents in `tasks/`, `tasks-backlog/`, `tasks-completed/` and `reference/` carry a frontmatter `status`; check it before treating the body as work. **Only `ready` is live work.** `draft` is a brief not yet decided; `deferred` (put off, the document says why), `wontfix`, `done` (kept for its measurements and reasoning) and `reference` (how something works now) are settled with the operator, as are items marked inline in a `ready` document (**Deferred**, **Wontfix**, **Decided, do not re-raise**). Raise a settled item again only with the measurement that changed.

`grep` here is ugrep, which silently skips gitignored paths, and all four folders are gitignored: name `.claude` in the search.

## Conventions

- Imports go through the package's own `#*` subpath map with an explicit extension (`#lib/utils/routing.ts`), sibling files included; extensionless ones don't resolve.
- Before creating a file or adding an import across packages or zones, run `pnpm exec fallow guard <files>`; it prints what that path may import and which rules apply.
- Client storage keys take the `rez-` prefix in kebab-case and live in `src/components/main/main-storage-keys.ts`; a pre-paint inline script receives them through `define:vars`. The player's keys are `pzm-<namespace>-*`, from `playerStorageNamespace` there.
- Code that touches `window` or another browser global goes under `src/components/**`; `src/lib/**` is build-time and server code, and ESLint fails browser globals there even when `astro check` passes.
- The `@xsynaptic/plazmoid-*` packages are pinned at their last npm release and their source is now closed, so the site adapts to the player as shipped. A change only the player can make goes to the operator first, because copying player code into this public repo would publish it again.

## Styling

- `pagefind-component.css` and `player.css` compile apart from `main.css` and repeat its layer statement, so a layer added to `main.css` goes into both.
- `media-frame` in `parts/utilities.css` is the placeholder behind every media image, Pagefind results included.
- `pnpm fix` leaves classes unsorted in `.astro` files (`prettier-plugin-tailwindcss` 0.8.1 can't read `prettier-plugin-astro` 1.x's AST), so write class strings in Tailwind's order by hand. Once a release ships tailwindlabs/prettier-plugin-tailwindcss#473, upgrade and confirm `pnpm fix` sorts a deliberately unsorted string.

## Content

`packages/content` is a **separate private repository**, nested here and gitignored as a whole, so `git clean -xdf` here deletes it, `.git` and all. Read its `AGENTS.md` before touching it, and open it as its own project for longer content work so its rules load.

The collections were generated once from a WordPress dump and are edited by hand; nothing regenerates them. `.claude/reference/wordpress-origins.md` covers the migration archive.

- Schemas import `z` from `'zod'`; the `'astro:content'` export is deprecated in Astro 7.
- A component added to `autoImport()` in the Astro config also needs its props in `MDXProvidedComponents` (`packages/content/global.d.ts`).
- **Selections** live in a Post's or Page's `selections` frontmatter and render through `<Selections>`. A selection's `entryId` (a Mix, Review or Post, by bare slug) fills every field it leaves unset, review body included; inline fields win.
- **Artists and labels are Credits** (`src/lib/schemas/credits.ts`), unlike every other vocabulary, which uses Astro `reference()`: a bare string is free text that links only if its slug matches a cataloged term, and `{ id, name? }` must resolve but only warns when it doesn't.

## Comments

`pnpm comments pending` and `pull` may run against `--store remote` (production). `approve`, `reject`, `spam` and `delete` there wait for the operator's go-ahead in the session, naming the ids: a decision is one-way and a delete is permanent.

## Build and checks

- `pnpm build` wraps `astro build` in the steps it needs, and doesn't type-check. Every script in `packages/scripts` also runs alone as `pnpm scripts <name>`.
- `pnpm check` and `pnpm fix` are the gate (`lefthook.yml`). `check` is green end to end, so anything it reports is yours.
- The Playwright suite runs on demand, outside `check`, and needs the content repository; specs that play audio need `ffmpeg`, and the `@smoke` subset plays none. `pnpm test-e2e` tests `dist/`, so build first; the other `test-e2e-*` scripts target the dev server, the smoke subset and the live site. `deploy-site` runs the smoke subset after its build.
- WebKit tests fail while the Mac's display is asleep, because Playwright's clicks wait for frames that never come. Wake the display and rerun before treating a WebKit failure as real.
