#!/usr/bin/env node
// scripts/post-build.mjs
// Post-build: mirror the dist into dist/insights/ so the platform can be
// served from a sub-path with all asset paths resolving correctly.

import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

const DIST = 'dist';
const SUBPATH = 'insights';
const DEST = join(DIST, SUBPATH);
const ABS_DEST = resolve(DEST);

async function copyDir(src, dst) {
  await mkdir(dst, { recursive: true });
  const entries = await readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = resolve(join(src, entry.name));
    const d = join(dst, entry.name);

    // CRITICAL: skip the destination directory itself. Without this, copying
    // dist/ → dist/insights/ recursively re-copies dist/insights/ → dist/insights/insights/...
    // until the path exceeds OS limits and crashes with ENAMETOOLONG.
    if (s === ABS_DEST) {
      continue;
    }

    if (entry.isDirectory()) {
      await copyDir(s, d);
    } else {
      await cp(s, d);
    }
  }
}

console.log(`[post-build] Mirroring ${DIST}/ → ${DEST}/`);
// Astro already built the CMS (incl. published article detail pages) under dist/insights/.
// Stash it OUTSIDE dist before wiping, then restore it on top of the mirror so the
// article pages (and any other /insights-routed pages) survive.
const CMS_TMP = 'dist-cms-tmp';
await rm(CMS_TMP, { recursive: true, force: true });
await copyDir(DEST, CMS_TMP);
await rm(DEST, { recursive: true, force: true });
await copyDir(DIST, DEST);
await copyDir(CMS_TMP, DEST);
await rm(CMS_TMP, { recursive: true, force: true });
console.log(`[post-build] Done. /insights/ sub-path is now servable (article pages preserved).`);

// ---------------------------------------------------------------------------
// Overlay the main site onto the dist ROOT, AFTER the /insights mirror exists.
// Source: main-site/ (index.html, testimonials.html, imgs/, videos/).
// Result:
//   dist/index.html          → main site            (christianfarioli.com/)
//   dist/insights/index.html → Insights homepage    (already mirrored, untouched)
// The main site is copied last, so its root index.html overwrites the Astro
// homepage at the root while the Insights copy under dist/insights/ stays intact.
// ---------------------------------------------------------------------------
const MAIN_SITE = 'main-site';
console.log(`[post-build] Overlaying ${MAIN_SITE}/ → ${DIST}/ (main site at root)`);
await copyDir(MAIN_SITE, DIST);
console.log('[post-build] Main site overlaid at root. christianfarioli.com/ now serves the main site.');

// ---------------------------------------------------------------------------
// Homepage "Latest Insights": replace the placeholder cards between the
// LATEST_INSIGHTS markers with the newest published articles, using the data
// Astro emitted at dist/home-latest.json (src/pages/home-latest.json.ts).
// The data file is removed afterwards so it never ships.
// ---------------------------------------------------------------------------
{
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
  const monthYear = (iso) => new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const cards = JSON.parse(await readFile(join(DIST, 'home-latest.json'), 'utf8'));
  if (cards.length === 0) throw new Error('[post-build] home-latest.json has no articles for the homepage');
  const html = cards.map((card, index) => `
                <a href="${escapeHtml(card.href)}" class="insight-card fade-up stagger-${index + 1}">
                    <div class="insight-card-image">
                        <img loading="lazy" decoding="async" src="${escapeHtml(card.image)}" alt="${escapeHtml(card.imageAlt)}">
                    </div>
                    <div class="insight-card-content">
                        <span class="insight-card-category">${escapeHtml(card.category)}</span>
                        <h3>${escapeHtml(card.title)}</h3>
                        <p>${escapeHtml(card.summary)}</p>
                        <div class="insight-card-meta">
                            <span>${Number(card.readingTime)} min read</span>${card.date ? `
                            <span>•</span>
                            <span>${escapeHtml(monthYear(card.date))}</span>` : ''}
                        </div>
                    </div>
                </a>`).join('\n');
  const homepage = join(DIST, 'index.html');
  const source = await readFile(homepage, 'utf8');
  const pattern = /<!-- LATEST_INSIGHTS:START[\s\S]*?<!-- LATEST_INSIGHTS:END -->/;
  if (!pattern.test(source)) throw new Error('[post-build] LATEST_INSIGHTS markers missing from main-site/index.html');
  await writeFile(homepage, source.replace(pattern, () => html.trimStart()));
  for (const file of [join(DIST, 'home-latest.json'), join(DEST, 'home-latest.json')]) await rm(file, { force: true });
  console.log(`[post-build] Homepage Latest Insights: ${cards.map((card) => card.href).join(', ')}`);
}

// Keep the static footers' copyright year current on every deploy.
{
  const year = String(new Date().getUTCFullYear());
  const pages = (await readdir(MAIN_SITE, { recursive: true })).filter((name) => name.endsWith('.html'));
  for (const page of pages) {
    const file = join(DIST, page);
    const source = await readFile(file, 'utf8');
    const updated = source.replace(/© \d{4} Prof\. Christian Farioli/g, `© ${year} Prof. Christian Farioli`);
    if (updated !== source) await writeFile(file, updated);
  }
}

// The mirror is a deployment detail, not a second publishing surface. Keep
// drafts only behind the existing /insights/admin authentication boundary,
// and keep new public pages at their single canonical locations.
for (const relativePath of ['admin', 'ai-pulse', 'insights/editorial-policy']) {
  const target = resolve(DIST, relativePath);
  if (!target.startsWith(resolve(DIST) + sep)) {
    throw new Error(`Refusing to remove a path outside dist: ${target}`);
  }
  await rm(target, { recursive: true, force: true });
}

// Shared editorial invitation across the existing Astro and static templates.
// Runs AFTER the original exposure guards; inactive builds remain byte-identical.
const { integratePreferredSources } = await import('./integrate-preferred-sources.mjs');
console.log('[preferred-sources]', await integratePreferredSources(DIST));
