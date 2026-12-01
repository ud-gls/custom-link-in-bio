const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const DIST_DIR = path.resolve('./dist');
const YAML_PATH = path.resolve('./links.yaml');
const TEMPLATE_PATH = path.resolve('./template.html');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html = '') {
  return decodeEntities(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractOfferTag(text = '') {
  const pct = text.match(/\b(\d{1,2}%\s*off|flat\s*\d{1,2}%)/i);
  if (pct) return pct[0].toUpperCase();
  const price = text.match(/(₹|Rs\.?\s*)\d[\d,]*/i);
  if (price) return price[0].replace(/\s+/g, '');
  return '';
}

async function fetchText(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: controller.signal
    });
    if (!res.ok) return null;
    return await res.text();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 1. Fetch & Parse Public Telegram Channel (https://t.me/s/<channel>)
async function fetchTelegramFeed(feed) {
  const handle = (feed.channel || '').replace(/^@/, '').trim();
  if (!handle) return [];
  const html = await fetchText(`https://t.me/s/${encodeURIComponent(handle)}`);
  if (!html) {
    console.warn(`⚠️ Telegram fetch failed for @${handle}`);
    return [];
  }

  const posts = [];
  const blocks = html.split('tgme_widget_message_wrap').slice(1);
  for (const block of blocks) {
    const linkMatch = block.match(/href="(https:\/\/t\.me\/[^"]+\/\d+)"/);
    const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const imgMatch = block.match(/background-image:url\('([^']+)'\)/);
    const timeMatch = block.match(/datetime="([^"]+)"/);

    if (!linkMatch) continue;
    const plain = textMatch ? stripTags(textMatch[1]) : '';
    if (!plain && !imgMatch) continue;

    // Also grab first external deal link inside message if present
    const extLink = textMatch ? (textMatch[1].match(/href="(https?:\/\/(?!t\.me)[^"]+)"/i)?.[1] || '') : '';
    const ts = timeMatch ? Date.parse(timeMatch[1]) || 0 : 0;

    posts.push({
      title: plain ? plain.slice(0, 88) + (plain.length > 88 ? '…' : '') : `Update on @${handle}`,
      excerpt: plain.slice(0, 140),
      link: extLink || linkMatch[1],
      sourceUrl: linkMatch[1],
      image: imgMatch ? imgMatch[1] : '',
      mediaType: 'TELEGRAM',
      offerTag: extractOfferTag(plain),
      source: feed.name || `@${handle}`,
      platform: 'telegram',
      accent: feed.accent || '#06b6d4',
      ts
    });
  }
  return posts.reverse().slice(0, feed.limit || 8);
}

// 2. Resolve YouTube @handle -> channel_id -> Fetch Videos & Shorts XML
async function fetchYouTubeFeed(feed) {
  let channelId = feed.channelId || '';
  if (!channelId && feed.handle) {
    const handle = feed.handle.startsWith('@') ? feed.handle : `@${feed.handle}`;
    const pageHtml = await fetchText(`https://www.youtube.com/${encodeURIComponent(handle)}`);
    if (pageHtml) {
      channelId =
        pageHtml.match(/"externalId":"(UC[\w-]+)"/)?.[1] ||
        pageHtml.match(/"channelId":"(UC[\w-]+)"/)?.[1] ||
        pageHtml.match(/channel_id=(UC[\w-]+)/)?.[1] || '';
    }
  }
  if (!channelId) {
    console.warn(`⚠️ Could not resolve YouTube channelId for ${feed.handle || feed.name}`);
    return [];
  }

  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`);
  if (!xml) return [];

  const posts = [];
  const entries = xml.split('<entry>').slice(1);
  for (const entry of entries.slice(0, feed.limit || 6)) {
    const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = decodeEntities(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
    const link = entry.match(/<link[^>]+href="([^"]+)"/)?.[1] || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : '');
    const pub = entry.match(/<published>([^<]+)<\/published>/)?.[1];
    const desc = stripTags(entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] || '');
    const isShort = link.includes('/shorts/') || /#shorts?\b/i.test(`${title} ${desc}`);

    if (!title || !link) continue;
    posts.push({
      title,
      excerpt: desc.slice(0, 120),
      link,
      image: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '',
      mediaType: isShort ? 'YT SHORT' : 'VIDEO',
      offerTag: '',
      source: feed.name || feed.handle || 'YouTube',
      platform: 'youtube',
      accent: feed.accent || '#ef4444',
      ts: pub ? Date.parse(pub) || 0 : 0
    });
  }
  return posts;
}

// 3. Fetch Standard RSS / Atom (Blogger, Tumblr, Medium, Substack, or IG/FB RSS bridges)
async function fetchRssFeed(feed) {
  if (!feed.rssUrl) return [];
  const xml = await fetchText(feed.rssUrl);
  if (!xml) {
    console.warn(`⚠️ RSS fetch failed for ${feed.name || feed.rssUrl}`);
    return [];
  }

  const isAtom = xml.includes('<entry>') && !xml.includes('<item>');
  const blocks = xml.split(isAtom ? '<entry>' : '<item>').slice(1);
  const posts = [];

  for (const block of blocks.slice(0, feed.limit || 6)) {
    const title = stripTags(block.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] || '');
    const link = isAtom
      ? (block.match(/<link[^>]+href="([^"]+)"/)?.[1] || '')
      : stripTags(block.match(/<link[^>]*>([\s\S]*?)<\/link>/)?.[1] || '');
    const pub = stripTags(block.match(/<(?:pubDate|published|updated)>([\s\S]*?)<\/(?:pubDate|published|updated)>/)?.[1] || '');
    const rawDesc =
      block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/)?.[1] ||
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/)?.[1] ||
      block.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1] || '';

    const img =
      block.match(/<media:thumbnail[^>]+url="([^"]+)"/)?.[1] ||
      block.match(/<media:content[^>]+url="([^"]+)"/)?.[1] ||
      block.match(/<enclosure[^>]+url="([^"]+)"/)?.[1] ||
      decodeEntities(rawDesc).match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] || '';

    const plain = stripTags(rawDesc);
    if (!title && !link) continue;

    posts.push({
      title: title || plain.slice(0, 80) || 'Latest Post',
      excerpt: plain.slice(0, 120),
      link,
      image: img,
      mediaType: (feed.mediaType || feed.platform || 'POST').toUpperCase(),
      offerTag: extractOfferTag(`${title} ${plain}`),
      source: feed.name || 'Feed',
      platform: feed.platform || 'blog',
      accent: feed.accent || '#06b6d4',
      ts: pub ? Date.parse(pub) || 0 : 0
    });
  }
  return posts;
}

async function run() {
  // 1. Validate YAML
  let config;
  try {
    config = yaml.load(fs.readFileSync(YAML_PATH, 'utf8'));
  } catch (err) {
    console.error(`❌ YAML SYNTAX ERROR:\n${err.message}`);
    process.exit(1);
  }

  const errors = [];
  if (!config || typeof config !== 'object') errors.push('links.yaml is empty.');
  if (!config.pages?.home) errors.push('pages.home is required.');
  if (!Array.isArray(config.links) || !config.links.length) errors.push('links[] must be non-empty.');

  const seenIds = new Set();
  (config.links || []).forEach((l, i) => {
    if (!l.id) errors.push(`links[${i}] missing id.`);
    else if (seenIds.has(l.id)) errors.push(`Duplicate link id "${l.id}".`);
    else seenIds.add(l.id);
    if (!l.title || !l.url) errors.push(`links[${i}] (${l.id}) missing title or url.`);
  });

  if (errors.length) {
    console.error('❌ VALIDATION FAILED:\n - ' + errors.join('\n - '));
    process.exit(1);
  }

  // 2. Prepare dist/
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.copyFileSync(YAML_PATH, path.join(DIST_DIR, 'links.yaml'));

  // 3. Build-Time Live Feed Aggregation (Telegram + YouTube + RSS + Pinned IG/FB Reels)
  const feedsByPage = {};
  for (const [pageKey, page] of Object.entries(config.pages)) {
    const feedDefs = page.feeds || [];
    const pinned = (page.featuredMedia || []).map(m => ({
      title: m.title,
      excerpt: m.excerpt || '',
      link: m.url,
      image: m.image || '',
      mediaType: (m.mediaType || m.platform || 'REEL').toUpperCase(),
      offerTag: m.offerTag || '',
      source: m.source || m.platform || 'Featured',
      platform: m.platform || 'instagram',
      accent: m.accent || page.accent || '#ec4899',
      ts: m.date ? Date.parse(m.date) || Date.now() : Date.now()
    }));

    const fetchedLists = await Promise.all(feedDefs.map(async (f) => {
      if (f.type === 'telegram') return fetchTelegramFeed(f);
      if (f.type === 'youtube') return fetchYouTubeFeed(f);
      return fetchRssFeed(f);
    }));

    const merged = [...pinned, ...fetchedLists.flat()]
      .filter(p => p && p.link)
      .sort((a, b) => (b.ts || 0) - (a.ts || 0))
      .slice(0, 24);

    feedsByPage[pageKey] = merged;
    console.log(`📡 [${pageKey}] aggregated ${merged.length} live posts/media`);
  }

  fs.writeFileSync(
    path.join(DIST_DIR, 'feeds.json'),
    JSON.stringify({ updatedAt: new Date().toISOString(), pages: feedsByPage }, null, 2),
    'utf8'
  );

  // 4. Generate All Pages + Static SEO Blocks
  const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  const baseUrl = (config.site?.baseUrl || 'https://ud-gls.github.io/custom-link-in-bio/').replace(/\/?$/, '/');
  const twitterHandle = config.site?.twitterHandle || '@UjasGrowth';
  const today = new Date().toISOString().split('T')[0];
  const escAttr = (s) => String(s || '').replace(/"/g, '&quot;');
  const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const sitemapUrls = [];
  const llmsLines = [
    `# ${config.profile?.name || 'Ujas Dubal'} — Multi-Brand Creator Hub`,
    `> ${config.profile?.bio || ''}`,
    `Primary URL: ${baseUrl}`,
    '',
    '## Dedicated Niche Hubs'
  ];

  for (const [pageKey, page] of Object.entries(config.pages)) {
    const isHome = pageKey === 'home' || !page.slug;
    const slug = isHome ? '' : page.slug.replace(/^\/|\/$/g, '');
    const outDir = isHome ? DIST_DIR : path.join(DIST_DIR, slug);
    const basePath = isHome ? './' : '../';
    const canonicalUrl = isHome ? baseUrl : `${baseUrl}${slug}/`;

    fs.mkdirSync(outDir, { recursive: true });

    const allowedCats = page.includeCategories || [];
    const pageLinks = (config.links || []).filter(l => allowedCats.includes(l.category));
    const pageClusters = (config.clusters || []).filter(c => allowedCats.includes(c.category));
    const allSameAs = [
      ...pageLinks.filter(l => l.category !== 'affiliate').map(l => l.url),
      ...pageClusters.flatMap(c => (c.accounts || []).map(a => a.url))
    ].filter(Boolean);

    const schemaGraph = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'ProfilePage',
          url: canonicalUrl,
          name: page.seoTitle || page.heading,
          description: page.seoDescription || page.subHeading,
          mainEntity: {
            '@type': 'Person',
            name: config.profile?.name || 'Ujas Dubal',
            alternateName: (page.handles || []).map(h => h.label),
            url: canonicalUrl,
            sameAs: [...new Set(allSameAs)]
          }
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: isHome
            ? [{ '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl }]
            : [
                { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
                { '@type': 'ListItem', position: 2, name: page.navTitle, item: canonicalUrl }
              ]
        }
      ]
    };

    // Crawler-readable static HTML block
    const noscriptHtml = `
      <h1>${escHtml(page.heading)}</h1>
      <p>${escHtml(page.seoDescription || page.subHeading)}</p>
      <ul>
        ${pageLinks.map(l => `<li><a href="${escAttr(l.url)}">${escHtml(l.title)} — ${escHtml(l.subtitle)}</a></li>`).join('')}
        ${(feedsByPage[pageKey] || []).slice(0, 6).map(f => `<li><a href="${escAttr(f.link)}">${escHtml(f.title)} (${escHtml(f.source)})</a></li>`).join('')}
      </ul>`;

    const html = template
      .replaceAll('{{THEME}}', escAttr(page.theme || 'cyberpunk'))
      .replaceAll('{{SEO_TITLE}}', escAttr(page.seoTitle || page.heading))
      .replaceAll('{{SEO_DESC}}', escAttr(page.seoDescription || page.subHeading))
      .replaceAll('{{CANONICAL_URL}}', escAttr(canonicalUrl))
      .replaceAll('{{OG_IMAGE}}', escAttr(page.ogImage || config.avatarPool?.fallback || ''))
      .replaceAll('{{TWITTER_HANDLE}}', escAttr(twitterHandle))
      .replaceAll('{{SCHEMA_JSON}}', JSON.stringify(schemaGraph))
      .replaceAll('{{NOSCRIPT_SEO}}', noscriptHtml)
      .replaceAll('{{PAGE_KEY}}', pageKey)
      .replaceAll('{{BASE_PATH}}', basePath);

    fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
    sitemapUrls.push({ loc: canonicalUrl, priority: isHome ? '1.0' : '0.85' });
    llmsLines.push(`- [${page.navTitle}](${canonicalUrl}): ${page.seoDescription || page.subHeading}`);
    console.log(`✅ Built: ${isHome ? 'index.html' : `${slug}/index.html`}`);
  }

  // 5. Write sitemap.xml, robots.txt & llms.txt
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.map(u => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n')}
</urlset>\n`;

  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${baseUrl}sitemap.xml\n`, 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'llms.txt'), llmsLines.join('\n') + '\n', 'utf8');
  console.log(`🎉 Built ${sitemapUrls.length} pages + feeds.json + sitemap.xml + llms.txt`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});