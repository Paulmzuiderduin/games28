import { readFile, access } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { buildSeoPages, buildSessionAliasPages } from '../src/lib/seo-pages.js';
import { canonicalRoutePath, getSessionPath } from '../src/lib/seo.js';

const runtime = JSON.parse(await readFile('src/data/runtime.json', 'utf8'));
const pages = buildSeoPages(runtime);
const aliasPages = buildSessionAliasPages(runtime);
const urls = new Set(pages.map((page) => page.url));
assert.equal(urls.size, pages.length, 'Duplicate canonical routes');

// Every alias is noindex, has a unique own URL and canonicalizes to a
// generated canonical session page.
const aliasUrls = new Set(aliasPages.map((page) => page.url));
assert.equal(aliasUrls.size, aliasPages.length, 'Duplicate alias routes');
for (const page of aliasPages) {
  assert.equal(page.indexable, false, `${page.url}: alias must be noindex`);
  assert.ok(page.canonicalUrl, `${page.url}: alias needs a canonicalUrl`);
  assert.ok(!urls.has(page.url), `${page.url}: alias URL collides with a canonical route`);
  assert.ok(urls.has(page.canonicalUrl), `${page.url}: canonical target ${page.canonicalUrl} is not generated`);
  const hrefs = [
    ...(page.links || []).map((link) => link.href),
    ...(page.sections || []).flatMap((section) =>
      (section.items || []).flatMap((item) => (item.links || []).map((link) => link.href))
    )
  ];
  for (const href of hrefs) {
    const match = String(href).match(/^(\/(?:countries|sports|sessions)\/[^"?#]*)/);
    if (!match) continue;
    const target = new URL(canonicalRoutePath(match[1]), page.url).href;
    assert.ok(urls.has(target), `${page.url}: link to non-generated route ${target}`);
  }
}

const sitemap = await readFile('dist/sitemap.xml', 'utf8');
const sitemapUrls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1].replace(/&amp;/g, '&'));
assert.deepEqual(
  sitemapUrls,
  pages.filter((page) => page.indexable !== false).map((page) => page.url)
);
assert.ok(!sitemap.includes('<lastmod>'), 'Do not publish check times as content modification dates');
for (const page of pages) {
  const path = new URL(page.url).pathname;
  assert.ok(path.endsWith('/'));
  const html = await readFile(`dist${path}index.html`, 'utf8');
  for (const pattern of [
    /<title>/g,
    /name="description"/g,
    /name="robots"/g,
    /rel="canonical"/g,
    /property="og:title"/g,
    /name="twitter:title"/g
  ]) {
    assert.equal([...html.matchAll(pattern)].length, 1, `${path}: duplicate or missing ${pattern}`);
  }
  const canonicalUrl = page.canonicalUrl || page.url;
  assert.ok(html.includes(`rel="canonical" href="${canonicalUrl}"`), path);
  assert.ok(
    html.includes(`name="robots" content="${page.indexable === false ? 'noindex,follow' : 'index,follow'}"`),
    path
  );
  for (const match of html.matchAll(/href="(\/(?:countries|sports|sessions)\/[^"?#]*)"/g)) {
    const target = new URL(match[1], page.url).href;
    assert.ok(urls.has(target), `${path}: link to non-generated route ${target}`);
  }
  for (const match of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) JSON.parse(match[1]);
}
// Every older event-row URL keeps working: either it is the canonical session
// URL itself or a prerendered noindex alias exists for it.
for (const entry of runtime.scheduleEntries) {
  await access(`dist${getSessionPath(entry.id)}/index.html`);
}
const sampleAlias = aliasPages[0];
if (sampleAlias) {
  const html = await readFile(`dist${new URL(sampleAlias.url).pathname}index.html`, 'utf8');
  assert.ok(html.includes('name="robots" content="noindex,follow"'), 'Event-row alias page should be noindex');
  assert.ok(
    html.includes(`rel="canonical" href="${sampleAlias.canonicalUrl}"`),
    'Event-row alias page should canonicalize to the session page'
  );
}
await access('dist/social-card.png');
const png = await readFile('dist/social-card.png');
assert.equal(png.readUInt32BE(16), 1200);
assert.equal(png.readUInt32BE(20), 630);
console.log(
  `SEO checks passed: ${pages.length} canonical HTML routes, ${aliasPages.length} alias routes, ${sitemapUrls.length} sitemap URLs.`
);
