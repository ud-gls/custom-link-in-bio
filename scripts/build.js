const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

let Resvg = null;
try { ({ Resvg } = require('@resvg/resvg-js')); } catch (e) {}

const DIST_DIR = path.resolve('./dist');
const YAML_PATH = path.resolve('./links.yaml');
const TEMPLATE_PATH = path.resolve('./template.html');
const ASSETS_DIR = path.resolve('./assets');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const BOT_WALLED_HOSTS = ['linkedin.com', 'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'threads.com', 'reddit.com'];

const escXml = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const escAttr = (s = '') => String(s).replace(/"/g, '&quot;');
const escHtml = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html = '') {
  return decodeEntities(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractReadableText(html = '', maxLen = 1400) {
  const withBreaks = decodeEntities(html)
    .replace(/<\/(p|div|h1|h2|h3|h4|li|blockquote)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return withBreaks.length > maxLen ? withBreaks.slice(0, maxLen).trim() + '…' : withBreaks;
}

function parseOfferMetrics(text = '') {
  let priceNum = null, discountPct = null, offerTag = '';
  const pctMatch = text.match(/\b(\d{1,2})\s*%\s*off|flat\s*(\d{1,2})\s*%/i);
  if (pctMatch) {
    discountPct = Number(pctMatch[1] || pctMatch[2]);
    offerTag = `${discountPct}% OFF`;
  }
  const priceMatch = text.match(/(?:₹|Rs\.?\s*)(\d[\d,]*)/i);
  if (priceMatch) {
    priceNum = Number(priceMatch[1].replace(/,/g, ''));
    if (!offerTag) offerTag = `₹${priceMatch[1]}`;
  }
  return { priceNum, discountPct, offerTag };
}

function buildTrackingScripts(tracking = {}) {
  const parts = [];
  const ga4 = (tracking.ga4Id || '').trim();
  const meta = (tracking.metaPixelId || '').trim();
  const clarity = (tracking.clarityId || '').trim();

  if (ga4) {
    parts.push(`<script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(ga4)});</script>`);
  }
  if (meta) {
    parts.push(`<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(meta)});fbq('track','PageView');</script>`);
  }
  if (clarity) {
    parts.push(`<script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script",${JSON.stringify(clarity)});</script>`);
  }
  return parts.join('\n  ');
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

function generateOgPng(outPath, { heading, subHeading, handles, accent, siteHost }) {
  if (!Resvg) return false;
  const safeAccent = accent || '#06b6d4';
  const handleLine = (handles || []).slice(0, 3).map(h => h.label).join('  •  ');
  const sub = (subHeading || '').slice(0, 82);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#06070a"/><stop offset="100%" stop-color="#131826"/></linearGradient>
      <radialGradient id="glow" cx="85%" cy="18%" r="55%"><stop offset="0%" stop-color="${escXml(safeAccent)}" stop-opacity="0.32"/><stop offset="100%" stop-color="${escXml(safeAccent)}" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#bg)"/>
    <rect width="1200" height="630" fill="url(#glow)"/>
    <rect x="0" y="0" width="1200" height="14" fill="${escXml(safeAccent)}"/>
    <rect x="64" y="64" width="1072" height="502" rx="28" fill="#0d111a" fill-opacity="0.72" stroke="${escXml(safeAccent)}" stroke-opacity="0.35" stroke-width="2"/>
    <text x="116" y="154" fill="${escXml(safeAccent)}" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="24" font-weight="700" letter-spacing="3">OFFICIAL CREATOR HUB</text>
    <text x="116" y="260" fill="#ffffff" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="60" font-weight="700">${escXml((heading || 'Ujas Dubal').slice(0, 34))}</text>
    <text x="116" y="330" fill="#cbd5e1" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="28">${escXml(sub)}</text>
    <text x="116" y="425" fill="${escXml(safeAccent)}" font-family="DejaVu Sans Mono, Liberation Mono, monospace" font-size="24" font-weight="700">${escXml(handleLine)}</text>
    <text x="116" y="518" fill="#94a3b8" font-family="DejaVu Sans Mono, Liberation Mono, monospace" font-size="22">${escXml(siteHost)}</text>
  </svg>`;

  try {
    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } });
    fs.writeFileSync(outPath, resvg.render().asPng());
    return true;
  } catch (e) {
    return false;
  }
}

async function fetchTelegramFeed(feed) {
  const handle = (feed.channel || '').replace(/^@/, '').trim();
  if (!handle) return [];
  const html = await fetchText(`https://t.me/s/${encodeURIComponent(handle)}`);
  if (!html) return [];

  const posts = [];
  for (const block of html.split('tgme_widget_message_wrap').slice(1)) {
    const linkMatch = block.match(/href="(https:\/\/t\.me\/[^"]+\/\d+)"/);
    const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const imgMatch = block.match(/background-image:url\('([^']+)'\)/);
    const timeMatch = block.match(/datetime="([^"]+)"/);
    if (!linkMatch) continue;
    const plain = textMatch ? stripTags(textMatch[1]) : '';
    if (!plain && !imgMatch) continue;

    const extLink = textMatch ? (textMatch[1].match(/href="(https?:\/\/(?!t\.me)[^"]+)"/i)?.[1] || '') : '';
    posts.push({
      title: plain ? plain.slice(0, 88) + (plain.length > 88 ? '…' : '') : `Update on @${handle}`,
      excerpt: plain.slice(0, 140),
      fullText: textMatch ? extractReadableText(textMatch[1], 900) : '',
      link: extLink || linkMatch[1],
      image: imgMatch ? imgMatch[1] : '',
      mediaType: 'TELEGRAM',
      ...parseOfferMetrics(plain),
      source: feed.name || `@${handle}`,
      platform: 'telegram',
      accent: feed.accent || '#06b6d4',
      ts: timeMatch ? Date.parse(timeMatch[1]) || 0 : 0
    });
  }
  return posts.reverse().slice(0, feed.limit || 10);
}

const ytChannelCache = new Map();
async function resolveYouTubeChannel(handle) {
  const clean = handle.startsWith('@') ? handle : `@${handle}`;
  if (ytChannelCache.has(clean)) return ytChannelCache.get(clean);
  const html = await fetchText(`https://www.youtube.com/${encodeURIComponent(clean)}`);
  const info = { channelId: '', subs: '' };
  if (html) {
    info.channelId =
      html.match(/"externalId":"(UC[\w-]+)"/)?.[1] ||
      html.match(/"channelId":"(UC[\w-]+)"/)?.[1] ||
      html.match(/channel_id=(UC[\w-]+)/)?.[1] || '';
    info.subs =
      html.match(/"subscriberCountText":\{"(?:accessibility":\{[^}]+\},)?"simpleText":"([^"]+)"/)?.[1] ||
      html.match(/"content":"([\d.,]+[KMB]?\s+subscribers)"/i)?.[1] || '';
  }
  ytChannelCache.set(clean, info);
  return info;
}

async function fetchYouTubeFeed(feed) {
  let channelId = feed.channelId || '';
  if (!channelId && feed.handle) channelId = (await resolveYouTubeChannel(feed.handle)).channelId;
  if (!channelId) return [];

  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`);
  if (!xml) return [];

  const posts = [];
  for (const entry of xml.split('<entry>').slice(1).slice(0, feed.limit || 6)) {
    const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = decodeEntities(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
    const link = entry.match(/<link[^>]+href="([^"]+)"/)?.[1] || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : '');
    const pub = entry.match(/<published>([^<]+)<\/published>/)?.[1];
    const desc = stripTags(entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] || '');
    const isShort = link.includes('/shorts/') || /#shorts?\b/i.test(`${title} ${desc}`);
    if (!title || !link) continue;
    posts.push({
      title, excerpt: desc.slice(0, 120), fullText: '', link,
      image: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '',
      mediaType: isShort ? 'YT SHORT' : 'VIDEO',
      priceNum: null, discountPct: null, offerTag: '',
      source: feed.name || feed.handle || 'YouTube', platform: 'youtube',
      accent: feed.accent || '#ef4444', ts: pub ? Date.parse(pub) || 0 : 0
    });
  }
  return posts;
}

async function fetchRssFeed(feed) {
  if (!feed.rssUrl) return [];
  const xml = await fetchText(feed.rssUrl);
  if (!xml) return [];

  const isAtom = xml.includes('<entry>') && !xml.includes('<item>');
  const blocks = xml.split(isAtom ? '<entry>' : '<item>').slice(1);
  const posts = [];

  for (const block of blocks.slice(0, feed.limit || 8)) {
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
    const fullText = extractReadableText(rawDesc, 1400);
    if (!title && !link) continue;

    posts.push({
      title: title || plain.slice(0, 80) || 'Latest Post',
      excerpt: plain.slice(0, 120),
      fullText,
      link,
      image: img,
      mediaType: (feed.mediaType || feed.platform || 'POST').toUpperCase(),
      ...parseOfferMetrics(`${title} ${plain}`),
      source: feed.name || 'Feed',
      platform: feed.platform || 'blog',
      accent: feed.accent || '#06b6d4',
      ts: pub ? Date.parse(pub) || 0 : 0
    });
  }
  return posts;
}

async function auditLinks(config) {
  if (!config.linkAudit?.enabled) return { brokenIds: new Set(), report: [] };
  const brokenIds = new Set(), report = [];
  await Promise.all((config.links || []).map(async (link) => {
    try {
      const host = new URL(link.url).hostname.replace(/^www\./, '');
      if (BOT_WALLED_HOSTS.some(b => host.endsWith(b))) return;
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(link.url, { method: 'HEAD', headers: { 'User-Agent': UA }, redirect: 'follow', signal: controller.signal });
      clearTimeout(t);
      if (res.status === 404 || res.status === 410) {
        report.push(`- ❌ \`${link.id}\` (${link.url}) returned **HTTP ${res.status}**`);
        if (link.category === 'affiliate' && config.linkAudit.autoHideBrokenAffiliates) brokenIds.add(link.id);
      }
    } catch (e) {}
  }));
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report.length ? `### 🔍 Broken Link Audit\n${report.join('\n')}\n` : `### ✅ Broken Link Audit\nAll auditable links returned healthy status codes.\n`);
  }
  return { brokenIds, report };
}

async function buildMediaKit(config, baseUrl, ogUrl, trackingHtml) {
  const mk = config.mediaKit;
  if (!mk?.enabled) return null;
  const channelStats = await Promise.all((mk.youtubeChannels || []).map(async (ch) => {
    const live = await resolveYouTubeChannel(ch.handle);
    return { ...ch, subs: live.subs || ch.fallbackSubs || 'Active Channel' };
  }));
  const dir = path.join(DIST_DIR, 'mediakit');
  fs.mkdirSync(dir, { recursive: true });
  const canonical = `${baseUrl}mediakit/`;
  const pillars = Object.entries(config.pages || {}).filter(([k]) => k !== 'home');

  const html = `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(config.profile?.name || 'Creator')} — Official Media Kit & Sponsorships</title>
  <meta name="description" content="${escAttr(mk.summary)}" /><link rel="canonical" href="${escAttr(canonical)}" />
  <meta property="og:title" content="${escAttr(config.profile?.name)} — Creator Media Kit" />
  <meta property="og:description" content="${escAttr(mk.summary)}" /><meta property="og:image" content="${escAttr(ogUrl)}" /><meta property="og:url" content="${escAttr(canonical)}" />
  ${trackingHtml}
  <script src="https://cdn.tailwindcss.com"></script>
  <style>body{background:#06070a;color:#f8fafc;font-family:system-ui,sans-serif;}@media print{body{background:#fff!important;color:#111827!important;}.no-print{display:none!important;}.print-card{background:#f8fafc!important;border:1px solid #cbd5e1!important;color:#0f172a!important;}.print-muted{color:#475569!important;}}</style>
</head>
<body class="min-h-screen py-10 px-4">
  <div class="max-w-3xl mx-auto space-y-8">
    <div class="flex flex-wrap items-center justify-between gap-3 no-print">
      <a href="../" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-cyan-500 hover:text-black text-xs font-medium transition">← Back to Main Hub</a>
      <button onclick="window.print()" class="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-semibold text-xs transition">Download / Save as PDF</button>
    </div>
    <header class="print-card rounded-2xl p-6 sm:p-8 bg-slate-900/80 border border-white/10 space-y-3">
      <div class="text-xs font-mono uppercase tracking-widest text-cyan-400">Official Creator Media Kit • Updated ${new Date().toISOString().split('T')[0]}</div>
      <h1 class="text-3xl sm:text-4xl font-bold">${escHtml(config.profile?.name || 'Ujas Dubal')}</h1>
      <p class="text-sm text-cyan-300 font-mono">${escHtml(mk.tagline)}</p>
      <p class="print-muted text-sm text-slate-300 leading-relaxed">${escHtml(mk.summary)}</p>
    </header>
    <section class="space-y-3">
      <h2 class="text-sm font-mono uppercase tracking-wider text-slate-400">Live YouTube Channel Network</h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        ${channelStats.map(c => `<a href="https://www.youtube.com/${encodeURIComponent(c.handle)}" target="_blank" rel="noopener" class="print-card rounded-2xl p-4 bg-slate-900/70 border border-white/10 hover:border-cyan-400/50 transition block"><div class="flex items-center justify-between gap-2"><div class="font-bold text-base">${escHtml(c.name)}</div><span class="px-2.5 py-0.5 rounded-full text-xs font-mono bg-red-500/20 text-red-300">${escHtml(c.subs)}</span></div><div class="print-muted text-xs text-slate-400 mt-1">${escHtml(c.handle)} • ${escHtml(c.niche)}</div></a>`).join('')}
      </div>
    </section>
    <section class="space-y-3">
      <h2 class="text-sm font-mono uppercase tracking-wider text-slate-400">Dedicated Audience Hubs (${pillars.length} Verticals)</h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${pillars.map(([k, p]) => `<a href="../${escAttr(p.slug)}/" class="print-card rounded-xl p-3.5 bg-slate-900/60 border border-white/10 block"><div class="font-semibold text-sm">${escHtml(p.navTitle)}</div><div class="print-muted text-xs text-slate-400 mt-0.5">${escHtml(p.shortDesc || p.subHeading)}</div></a>`).join('')}
      </div>
    </section>
    <section class="space-y-3">
      <h2 class="text-sm font-mono uppercase tracking-wider text-slate-400">Collaboration & Sponsorship Formats</h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        ${(mk.collabFormats || []).map(f => `<div class="print-card rounded-xl p-4 bg-slate-900/60 border border-white/10"><div class="font-semibold text-sm text-cyan-300">${escHtml(f.title)}</div><p class="print-muted text-xs text-slate-300 mt-1 leading-relaxed">${escHtml(f.desc)}</p></div>`).join('')}
      </div>
    </section>
    <footer class="print-card rounded-2xl p-6 bg-slate-900/80 border border-cyan-500/30 flex flex-wrap items-center justify-between gap-4">
      <div><div class="font-bold text-base">Book a Campaign or Collaboration</div><div class="print-muted text-xs text-slate-400 mt-0.5">${escHtml(mk.contactEmail)} • ${escHtml(config.profile?.location || 'Ahmedabad, India')}</div></div>
      <div class="flex gap-2 no-print">
        <a href="mailto:${escAttr(mk.contactEmail)}?subject=Brand%20Collaboration%20Inquiry" class="px-4 py-2 rounded-xl bg-cyan-500 text-black font-semibold text-xs">Email Me</a>
        <a href="${escAttr(mk.linkedin)}" target="_blank" rel="noopener" class="px-4 py-2 rounded-xl bg-white/10 text-white font-semibold text-xs">LinkedIn</a>
      </div>
    </footer>
  </div>
</body>
</html>`;
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  return canonical;
}

async function run() {
  let config;
  try { config = yaml.load(fs.readFileSync(YAML_PATH, 'utf8')); }
  catch (err) { console.error(`❌ YAML SYNTAX ERROR:\n${err.message}`); process.exit(1); }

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
  if (errors.length) { console.error('❌ VALIDATION FAILED:\n - ' + errors.join('\n - ')); process.exit(1); }

  const { brokenIds } = await auditLinks(config);
  if (brokenIds.size > 0) config.links = config.links.filter(l => !brokenIds.has(l.id));

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, 'og'), { recursive: true });
  if (fs.existsSync(ASSETS_DIR)) fs.cpSync(ASSETS_DIR, path.join(DIST_DIR, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(DIST_DIR, 'links.yaml'), yaml.dump(config), 'utf8');

  const feedsByPage = {}, allMasterItems = [];
  for (const [pageKey, page] of Object.entries(config.pages)) {
    const pinned = (page.featuredMedia || []).map(m => ({
      title: m.title, excerpt: m.excerpt || '', fullText: m.fullText || m.excerpt || '', link: m.url, image: m.image || '',
      mediaType: (m.mediaType || m.platform || 'NOTE').toUpperCase(),
      ...parseOfferMetrics(`${m.title} ${m.excerpt || ''}`),
      source: m.source || m.platform || 'Featured', platform: m.platform || 'substack',
      accent: m.accent || page.accent || '#ff6719', ts: m.date ? Date.parse(m.date) || Date.now() : Date.now()
    }));

    const fetched = await Promise.all((page.feeds || []).map(async (f) => {
      if (f.type === 'telegram') return fetchTelegramFeed(f);
      if (f.type === 'youtube') return fetchYouTubeFeed(f);
      return fetchRssFeed(f);
    }));

    const merged = [...pinned, ...fetched.flat()].filter(p => p && p.link).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 24);
    feedsByPage[pageKey] = merged;
    merged.forEach(item => allMasterItems.push({ ...item, hub: page.navTitle || pageKey }));
    console.log(`📡 [${pageKey}] aggregated ${merged.length} live posts/media`);
  }

  fs.writeFileSync(path.join(DIST_DIR, 'feeds.json'), JSON.stringify({ updatedAt: new Date().toISOString(), pages: feedsByPage }, null, 2), 'utf8');

  const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  const trackingHtml = buildTrackingScripts(config.tracking);
  const baseUrl = (config.site?.baseUrl || 'https://ud-gls.github.io/custom-link-in-bio/').replace(/\/?$/, '/');
  const siteHost = baseUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const twitterHandle = config.site?.twitterHandle || '@UjasGrowth';
  const today = new Date().toISOString().split('T')[0];
  const sitemapUrls = [];
  const llmsLines = [`# ${config.profile?.name || 'Ujas Dubal'} — Multi-Brand Creator Hub`, `> ${config.profile?.bio || ''}`, `Primary URL: ${baseUrl}`, `Master RSS Feed: ${baseUrl}feed.xml`, '', '## Dedicated Niche Hubs'];

  for (const [pageKey, page] of Object.entries(config.pages)) {
    const isHome = pageKey === 'home' || !page.slug;
    const slug = isHome ? '' : page.slug.replace(/^\/|\/$/g, '');
    const outDir = isHome ? DIST_DIR : path.join(DIST_DIR, slug);
    const basePath = isHome ? './' : '../';
    const canonicalUrl = isHome ? baseUrl : `${baseUrl}${slug}/`;
    fs.mkdirSync(outDir, { recursive: true });

    const ogPngPath = path.join(DIST_DIR, 'og', `og-${pageKey}.png`);
    const renderedOg = generateOgPng(ogPngPath, { heading: page.heading, subHeading: page.subHeading, handles: page.handles, accent: page.accent, siteHost: isHome ? siteHost : `${siteHost}/${slug}` });
    const finalOgUrl = renderedOg ? `${baseUrl}og/og-${pageKey}.png` : (page.ogImage || config.avatarPool?.fallback || '');

    const allowedCats = page.includeCategories || [];
    const pageLinks = (config.links || []).filter(l => allowedCats.includes(l.category));
    const pageClusters = (config.clusters || []).filter(c => allowedCats.includes(c.category));
    const allSameAs = [...pageLinks.filter(l => l.category !== 'affiliate').map(l => l.url), ...pageClusters.flatMap(c => (c.accounts || []).map(a => a.url))].filter(Boolean);

    const schemaGraph = {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'ProfilePage', url: canonicalUrl, name: page.seoTitle || page.heading, description: page.seoDescription || page.subHeading, mainEntity: { '@type': 'Person', name: config.profile?.name || 'Ujas Dubal', alternateName: (page.handles || []).map(h => h.label), url: canonicalUrl, sameAs: [...new Set(allSameAs)] } },
        { '@type': 'BreadcrumbList', itemListElement: isHome ? [{ '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl }] : [{ '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl }, { '@type': 'ListItem', position: 2, name: page.navTitle, item: canonicalUrl }] }
      ]
    };

    const noscriptHtml = `<h1>${escHtml(page.heading)}</h1><p>${escHtml(page.seoDescription || page.subHeading)}</p><ul>${pageLinks.map(l => `<li><a href="${escAttr(l.url)}">${escHtml(l.title)}</a></li>`).join('')}</ul>`;

    const html = template
      .replaceAll('{{THEME}}', escAttr(page.theme || 'cyberpunk'))
      .replaceAll('{{SEO_TITLE}}', escAttr(page.seoTitle || page.heading))
      .replaceAll('{{SEO_DESC}}', escAttr(page.seoDescription || page.subHeading))
      .replaceAll('{{CANONICAL_URL}}', escAttr(canonicalUrl))
      .replaceAll('{{OG_IMAGE}}', escAttr(finalOgUrl))
      .replaceAll('{{TWITTER_HANDLE}}', escAttr(twitterHandle))
      .replaceAll('{{SCHEMA_JSON}}', JSON.stringify(schemaGraph))
      .replaceAll('{{TRACKING_SCRIPTS}}', trackingHtml)
      .replaceAll('{{NOSCRIPT_SEO}}', noscriptHtml)
      .replaceAll('{{PAGE_KEY}}', pageKey)
      .replaceAll('{{BASE_PATH}}', basePath);

    fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
    sitemapUrls.push({ loc: canonicalUrl, priority: isHome ? '1.0' : '0.85' });
    llmsLines.push(`- [${page.navTitle}](${canonicalUrl}): ${page.seoDescription || page.subHeading}`);
  }

  const mkOgPath = path.join(DIST_DIR, 'og', 'og-mediakit.png');
  const mkOgOk = generateOgPng(mkOgPath, { heading: `${config.profile?.name || 'Ujas Dubal'} — Media Kit`, subHeading: config.mediaKit?.tagline || 'Official Creator Sponsorships', handles: [{ label: '@ComedyFunNetwork' }, { label: '@Learn_With_UD' }, { label: '@ujasveil' }], accent: '#06b6d4', siteHost: `${siteHost}/mediakit` });
  const mkCanonical = await buildMediaKit(config, baseUrl, mkOgOk ? `${baseUrl}og/og-mediakit.png` : '', trackingHtml);
  if (mkCanonical) { sitemapUrls.push({ loc: mkCanonical, priority: '0.8' }); llmsLines.push(`- [Creator Media Kit](${mkCanonical}): Official sponsorship & reach overview.`); }

  for (const r of (config.redirects || [])) {
    const slug = r.slug.replace(/^\/|\/$/g, ''), dir = path.join(DIST_DIR, 'go', slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><meta name="robots" content="noindex,nofollow"/><title>Redirecting...</title><meta http-equiv="refresh" content="0;url=${escAttr(r.url)}"/><script>window.location.replace(${JSON.stringify(r.url)});</script></head><body style="background:#06070a;color:#fff;font-family:sans-serif;display:grid;place-items:center;min-height:100vh;"><a href="${escAttr(r.url)}" style="color:#06b6d4;">Continue to ${escHtml(r.title || slug)} →</a></body></html>`, 'utf8');
  }

  const seenFeedLinks = new Set();
  const uniqueMaster = allMasterItems.filter(it => it.link && !seenFeedLinks.has(it.link) && seenFeedLinks.add(it.link)).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 40);
  fs.writeFileSync(path.join(DIST_DIR, 'feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n    <title>${escXml(config.profile?.name || 'Ujas Dubal')} — Unified Creator Feed</title>\n    <link>${escXml(baseUrl)}</link>\n    <description>${escXml(config.profile?.bio || '')}</description>\n    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n${uniqueMaster.map(it => `    <item><title>${escXml(it.title)}</title><link>${escXml(it.link)}</link><guid isPermaLink="true">${escXml(it.link)}</guid><pubDate>${new Date(it.ts || Date.now()).toUTCString()}</pubDate><category>${escXml(it.hub)}</category><description>${escXml(`[${it.source}] ${it.excerpt || it.title}`)}</description></item>`).join('\n')}\n  </channel>\n</rss>\n`, 'utf8');

  const pwa = config.pwa || {};
  fs.writeFileSync(path.join(DIST_DIR, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#06b6d4"/><stop offset="100%" stop-color="#a855f7"/></linearGradient></defs><rect width="512" height="512" rx="112" fill="#06070a"/><rect x="24" y="24" width="464" height="464" rx="92" fill="none" stroke="url(#g)" stroke-width="18"/><text x="50%" y="56%" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-weight="800" font-size="210">UD</text></svg>`, 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'manifest.json'), JSON.stringify({ name: pwa.name || 'Creator Hub', short_name: pwa.shortName || 'Hub', start_url: baseUrl, scope: baseUrl, display: 'standalone', background_color: pwa.backgroundColor || '#06070a', theme_color: pwa.themeColor || '#06b6d4', icons: [{ src: `${baseUrl}icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }] }, null, 2), 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'sw.js'), `const C='hub-v3';self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(C).then(ca=>ca.put(e.request,c)).catch(()=>{});return r;}).catch(()=>caches.match(e.request)));});`, 'utf8');

  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map(u => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n')}\n</urlset>\n`, 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /go/\n\nSitemap: ${baseUrl}sitemap.xml\n`, 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'llms.txt'), llmsLines.join('\n') + '\n', 'utf8');
  console.log(`🎉 Built ${sitemapUrls.length} pages + Substack RSS + Quick Read + OG PNGs + feed.xml + sitemap.xml!`);
}

run().catch(err => { console.error(err); process.exit(1); });