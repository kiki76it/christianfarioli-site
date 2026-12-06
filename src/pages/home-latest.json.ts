// src/pages/home-latest.json.ts
// Build-time data for the main-site homepage "Latest Insights" cards.
// scripts/post-build.mjs reads dist/home-latest.json, renders the cards into
// dist/index.html, then deletes this file so it is never deployed.
//
// AI Pulse (daily news) and the legacy WordPress archive are left out: the
// homepage section presents current thought-leadership articles.
//
// Note: the cards only refresh when the site is rebuilt (every merge to main).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { categoryLabel, estimateReadingTime, imageSrc, insightHref, publicOnly, sortByDateDesc } from '~/lib/insights';

const EXCLUDED = new Set(['ai-pulse', 'advanced-strategies']);
const COUNT = 3;

export const GET: APIRoute = async () => {
  const newest = sortByDateDesc(publicOnly(await getCollection('insights')))
    .filter((entry) => !EXCLUDED.has(entry.data.category));
  // Articles are often published in batches with one timestamp, so prefer the
  // newest article from different categories, then fill any remaining slots.
  const seen = new Set<string>();
  const varied = newest.filter((entry) => !seen.has(entry.data.category) && seen.add(entry.data.category));
  const entries = [...varied, ...newest.filter((entry) => !varied.includes(entry))].slice(0, COUNT);

  const cards = entries.map((entry) => {
    const date = entry.data.publishedAt ?? entry.data.scheduledFor;
    return {
      href: insightHref(entry),
      title: entry.data.title,
      summary: entry.data.excerpt ?? entry.data.description,
      category: categoryLabel(entry.data.category),
      image: imageSrc(entry.data.featuredImage),
      imageAlt: entry.data.featuredImageAlt,
      readingTime: entry.data.readingTime ?? estimateReadingTime(entry.body ?? ''),
      date: date ? date.toISOString() : null,
    };
  });

  return new Response(JSON.stringify(cards, null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
