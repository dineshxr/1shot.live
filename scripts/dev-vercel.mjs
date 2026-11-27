// Local stand-in for Vercel without `vercel dev`: applies the vercel.json-style
// rewrites for the server-rendered routes to the real api/ handlers and serves
// everything else as static files. Data comes from the production Supabase
// project (read-only anon key, same as the live site).
//   node scripts/dev-vercel.mjs   ->  http://localhost:8791
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT); // lib/ssr.js getShell() reads index.html from cwd
const PORT = Number(process.env.PORT) || 8791;
const load = async (f) => (await import(path.join(ROOT, 'api', `${f}.js`))).default;
const H = { startup: await load('startup'), blog: await load('blog'), category: await load('category'), sitemap: await load('sitemap') };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
};
const ALIASES = { '/': '/index.html', '/featured': '/featured.html', '/submit': '/submit.html', '/pricing': '/pricing.html', '/dashboard': '/dashboard.html' };
const wrap = (res) => ({ setHeader: (k, v) => res.setHeader(k, v), status(c) { res.statusCode = c; return this; }, send(b) { res.end(b); } });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(u.pathname);
  const q = Object.fromEntries(u.searchParams);
  const run = (h, extra) => h({ headers: { host: 'www.submithunt.com' }, query: { ...q, ...extra }, url: req.url }, wrap(res));
  let m;
  try {
    if ((m = p.match(/^\/startup\/([^/]+)$/))) return await run(H.startup, { slug: m[1] });
    if ((m = p.match(/^\/blog\/([^/]+)$/))) return await run(H.blog, { slug: m[1] });
    if (p === '/blog') return await run(H.blog, {});
    if ((m = p.match(/^\/category\/([^/]+)$/))) return await run(H.category, { slug: m[1] });
    if (p === '/sitemap.xml') return await run(H.sitemap, {});
    const file = path.join(ROOT, ALIASES[p] || p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404;
      return res.end('not found');
    }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    res.statusCode = 500;
    res.end(String((e && e.stack) || e));
  }
}).listen(PORT, () => console.log(`dev-vercel on http://localhost:${PORT}`));
