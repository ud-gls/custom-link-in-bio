const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const DIST_DIR = path.resolve('./dist');
const YAML_PATH = path.resolve('./links.yaml');
const TEMPLATE_PATH = path.resolve('./template.html');

// 1. Parse & Validate links.yaml
let config;
try {
  config = yaml.load(fs.readFileSync(YAML_PATH, 'utf8'));
} catch (err) {
  console.error(`❌ YAML SYNTAX ERROR:\n${err.message}`);
  process.exit(1);
}

const errors = [];
if (!config || typeof config !== 'object') errors.push('links.yaml is empty.');
if (!config.pages || !config.pages.home) errors.push('pages.home is required.');
if (!Array.isArray(config.links) || config.links.length === 0) errors.push('links[] must be non-empty.');

const seenIds = new Set();
(config.links || []).forEach((l, i) => {
  if (!l.id) errors.push(`links[${i}] missing "id".`);
  else if (seenIds.has(l.id)) errors.push(`Duplicate link id "${l.id}".`);
  else seenIds.add(l.id);
  if (!l.title || !l.url) errors.push(`links[${i}] (${l.id}) missing title or url.`);
});

if (errors.length > 0) {
  console.error('❌ VALIDATION FAILED:\n - ' + errors.join('\n - '));
  process.exit(1);
}

// 2. Prepare dist/ directory
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });
fs.copyFileSync(YAML_PATH, path.join(DIST_DIR, 'links.yaml'));

const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
const baseUrl = (config.site?.baseUrl || 'https://ud-gls.github.io/custom-link-in-bio/').replace(/\/?$/, '/');
const twitterHandle = config.site?.twitterHandle || '@UjasGrowth';
const today = new Date().toISOString().split('T')[0];

const escapeAttr = (str) => String(str || '').replace(/"/g, '&quot;');
const sitemapUrls = [];

// 3. Generate Main Page + Every Sub-page
for (const [pageKey, page] of Object.entries(config.pages)) {
  const isHome = pageKey === 'home' || !page.slug;
  const slug = isHome ? '' : page.slug.replace(/^\/|\/$/g, '');
  const outDir = isHome ? DIST_DIR : path.join(DIST_DIR, slug);
  const basePath = isHome ? './' : '../';
  const canonicalUrl = isHome ? baseUrl : `${baseUrl}${slug}/`;

  fs.mkdirSync(outDir, { recursive: true });

  // Collect page-specific sameAs URLs for Schema.org SEO
  const allowedCats = page.includeCategories || [];
  const pageUrls = (config.links || [])
    .filter(l => allowedCats.includes(l.category) && l.category !== 'affiliate')
    .map(l => l.url);

  const schemaJson = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: canonicalUrl,
    name: page.seoTitle || page.heading,
    description: page.seoDescription || page.subHeading,
    mainEntity: {
      '@type': 'Person',
      name: config.profile?.name || 'Ujas Dubal',
      alternateName: config.profile?.handle || '@ujasveil',
      url: canonicalUrl,
      sameAs: [...new Set(pageUrls)]
    }
  });

  const html = template
    .replaceAll('{{THEME}}', escapeAttr(page.theme || 'cyberpunk'))
    .replaceAll('{{SEO_TITLE}}', escapeAttr(page.seoTitle || page.heading))
    .replaceAll('{{SEO_DESC}}', escapeAttr(page.seoDescription || page.subHeading))
    .replaceAll('{{CANONICAL_URL}}', escapeAttr(canonicalUrl))
    .replaceAll('{{OG_IMAGE}}', escapeAttr(page.ogImage || config.avatarPool?.fallback || ''))
    .replaceAll('{{TWITTER_HANDLE}}', escapeAttr(twitterHandle))
    .replaceAll('{{SCHEMA_JSON}}', schemaJson)
    .replaceAll('{{PAGE_KEY}}', pageKey)
    .replaceAll('{{BASE_PATH}}', basePath);

  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
  sitemapUrls.push({ loc: canonicalUrl, priority: isHome ? '1.0' : '0.8' });
  console.log(`✅ Built: ${isHome ? 'index.html' : `${slug}/index.html`} -> ${canonicalUrl}`);
}

// 4. Generate sitemap.xml & robots.txt
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')}
</urlset>\n`;

fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');
fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${baseUrl}sitemap.xml\n`, 'utf8');

console.log(`🎉 Successfully built ${sitemapUrls.length} pages + sitemap.xml + robots.txt!`);
