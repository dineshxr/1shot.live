// Dynamic Open Graph image for a startup: /api/og.js?slug=<slug>
// Renders a 1200x630 card with @vercel/og (Satori) in the site's visual
// language — the same row the homepage feed shows: Inter, white card on the
// #fafafa page, violet rail + check for Premium/Featured, a medal for a day's
// top 3, the gold check for badge-verified listings.
//
// @vercel/og is imported dynamically inside the try/catch so a bundling/WASM
// problem can never fail the build — on ANY failure (package missing, font or
// image fetch, startup not found) it 302s to the startup screenshot or the
// site default, so og:image always resolves to a valid image.

const SUPABASE_URL = 'https://lbayphzxmdtdmrqmeomt.supabase.co';
const SUPABASE_ANON =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxiYXlwaHp4bWR0ZG1ycW1lb210Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDA5NTAyNTYsImV4cCI6MjA1NjUyNjI1Nn0.uSt7ll1Gy_TtbHxTyRtkyToZBIbW7ud18X45k5BdzKo';
const SITE = 'https://www.submithunt.com';
const FALLBACK = `${SITE}/og-image.png?v=20261126`;

// Inter from Fontsource (WOFF — Satori can't read WOFF2). Cached per instance.
const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.18/files';
const FONT_WEIGHTS = [400, 600, 700, 800];
let fontsPromise = null;
const loadFonts = () => {
  if (!fontsPromise) {
    fontsPromise = Promise.all(
      FONT_WEIGHTS.map(async (weight) => {
        const r = await fetch(`${FONT_BASE}/inter-latin-${weight}-normal.woff`);
        if (!r.ok) throw new Error(`font ${weight}: ${r.status}`);
        return { name: 'Inter', data: await r.arrayBuffer(), weight, style: 'normal' };
      })
    ).catch((e) => {
      fontsPromise = null; // retry on the next request
      throw e;
    });
  }
  return fontsPromise;
};

const INK = '#111827';
const MUTED = '#4b5563';
const SUBTLE = '#9ca3af';
const LINE = '#e5e7eb';
const VIOLET = '#7c3aed';
const METALS = { 1: ['#f5c542', '#92400e'], 2: ['#cbd5e1', '#475569'], 3: ['#e0995e', '#7c2d12'] };
const SEAL_PATH =
  'M22.5 12c0-1.47-.81-2.75-2.01-3.42.32-1.3-.02-2.72-1.03-3.73s-2.43-1.35-3.73-1.03C15.03.81 13.75 0 12 0S8.97.81 8.27 2.79c-1.3-.32-2.72.02-3.73 1.03S3.19 6.25 3.51 7.55C2.31 8.22 1.5 9.5 1.5 12s.81 2.75 2.01 3.42c-.32 1.3.02 2.72 1.03 3.73s2.43 1.35 3.73 1.03C8.97 22.19 10.25 24 12 24s3.03-.81 3.73-2.79c1.3.32 2.72-.02 3.73-1.03s1.35-2.43 1.03-3.73C21.69 14.75 22.5 13.47 22.5 12z';
const TICK_PATH = 'M10.62 15.53l-3.15-3.15 1.32-1.32 1.83 1.83 4.55-4.55 1.32 1.33z';

// Satori renders PNG, JPEG, GIF and SVG. Fetch the logo first (short timeout)
// and inline it; anything else (.ico, WebP, errors) falls back to the letter tile.
const LOGO_TYPES = /^image\/(png|jpe?g|gif|svg\+xml)$/i;
async function loadLogo(url) {
  if (!url || !/^https?:\/\//.test(url)) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'SubmitHuntOG/1.0 (+https://www.submithunt.com)' } });
    clearTimeout(timer);
    const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    if (!r.ok || !LOGO_TYPES.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 1500000) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

const h = (type, props) => ({ type, props: props || {} });
// Full-width ASCII variants (｜：，（） — common in pasted names) aren't in
// Inter; map them to their ASCII forms so they don't render as empty boxes.
const norm = (s) =>
  String(s == null ? '' : s)
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ');
const clip = (s, n) => {
  s = norm(s).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const fmtDate = (iso) => {
  const d = iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : '';
};

const seal = (fill, size) =>
  h('svg', {
    width: size, height: size, viewBox: '0 0 24 24',
    children: [h('path', { d: SEAL_PATH, fill }), h('path', { d: TICK_PATH, fill: '#ffffff' })],
  });

const medal = (place, size) => {
  const [fill, dark] = METALS[place];
  return h('svg', {
    width: size, height: Math.round(size * 34 / 28), viewBox: '0 0 28 34',
    children: [
      h('path', { d: 'M8 0h5l-3 11H5z', fill: dark, fillOpacity: 0.85 }),
      h('path', { d: 'M15 0h5l3 11h-5z', fill: dark, fillOpacity: 0.6 }),
      h('circle', { cx: 14, cy: 21, r: 11.5, fill, stroke: dark, strokeOpacity: 0.35 }),
      h('circle', { cx: 14, cy: 21, r: 8.5, fill: 'none', stroke: '#ffffff', strokeOpacity: 0.55 }),
    ],
  });
};

const pill = (children, style) =>
  h('div', {
    style: {
      display: 'flex', alignItems: 'center', gap: '10px', borderRadius: '9999px', padding: '10px 20px',
      fontSize: '24px', fontWeight: 600, ...style,
    },
    children,
  });

export default async function handler(req, res) {
  const slug = req.query && req.query.slug ? String(req.query.slug) : '';
  let s = null;
  try {
    if (slug) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/startups?select=title,tagline,description,category,upvote_count,logo_url,screenshot_url,plan,backlink_verified_at,daily_rank,launch_date,created_at&slug=eq.${encodeURIComponent(slug)}&limit=1`,
        { headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` } }
      );
      if (r.ok) {
        const a = await r.json();
        s = a && a[0];
      }
    }
  } catch {
    s = null;
  }

  try {
    const [{ ImageResponse }, fonts, logo] = await Promise.all([
      import('@vercel/og'),
      loadFonts(),
      loadLogo(s && s.logo_url),
    ]);
    const name = (s && s.title) || 'SubmitHunt';
    const nameText = clip(name, 44);
    const nameSize = nameText.length <= 16 ? 64 : nameText.length <= 24 ? 54 : 44;
    const tagline = (s && (s.tagline || s.description)) || 'Discover and launch new startups & AI tools';
    const category = (s && s.category) || 'Startup';
    const votes = (s && Number(s.upvote_count)) || 0;
    const initial = (name.trim().charAt(0) || 'S').toUpperCase();
    const paid = s && (s.plan === 'premium' || s.plan === 'featured');
    const place = s && [1, 2, 3].includes(Number(s.daily_rank)) ? Number(s.daily_rank) : null;
    const verified = s && !!s.backlink_verified_at;
    const launched = s ? fmtDate(s.launch_date || s.created_at) : '';

    // Card wash + left rail mirror the feed row tiers.
    const wash = paid
      ? 'linear-gradient(90deg, rgba(139,92,246,0.11), rgba(255,255,255,0) 62%)'
      : place === 1 ? 'linear-gradient(90deg, rgba(234,179,8,0.12), rgba(255,255,255,0) 60%)'
      : place === 2 ? 'linear-gradient(90deg, rgba(148,163,184,0.16), rgba(255,255,255,0) 60%)'
      : place === 3 ? 'linear-gradient(90deg, rgba(194,112,61,0.12), rgba(255,255,255,0) 60%)'
      : 'linear-gradient(90deg, #ffffff, #ffffff)';
    const rail = paid
      ? (s.plan === 'featured' ? 'linear-gradient(180deg, #fb7185, #f59e0b, #8b5cf6, #38bdf8)' : '#8b5cf6')
      : null;

    const badges = [];
    if (paid) {
      badges.push(pill([seal(VIOLET, 26), s.plan === 'featured' ? 'Featured launch' : 'Premium launch'], { background: '#f5f3ff', color: '#5b21b6', border: '1px solid #ddd6fe' }));
    }
    if (place) {
      badges.push(pill([medal(place, 22), `#${place} of the day`], { background: '#ffffff', color: INK, border: `1px solid ${LINE}` }));
    }
    if (verified && !paid) {
      badges.push(pill([seal('#d97706', 26), 'Verified backlink'], { background: '#fffbeb', color: '#92400e', border: '1px solid #fde68a' }));
    }

    const element = h('div', {
      style: {
        height: '100%', width: '100%', display: 'flex', flexDirection: 'column',
        background: '#fafafa', padding: '48px 60px 44px', fontFamily: 'Inter', color: INK,
      },
      children: [
        // top bar: brand + launch date
        h('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
          children: [
            h('div', { style: { display: 'flex', fontSize: '28px', fontWeight: 700, letterSpacing: '-0.02em' }, children: 'SubmitHunt' }),
            launched ? h('div', { style: { display: 'flex', fontSize: '24px', color: SUBTLE }, children: `Launched ${launched}` }) : h('div', {}),
          ],
        }),
        // the listing card
        h('div', {
          style: {
            marginTop: '30px', flexGrow: 1, display: 'flex', position: 'relative', overflow: 'hidden',
            background: '#ffffff', border: `1px solid ${LINE}`, borderRadius: '28px',
            boxShadow: '0 24px 60px -16px rgba(17,24,39,0.18)',
          },
          children: [
            h('div', { style: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundImage: wash } }),
            ...(rail
              ? [h('div', { style: { position: 'absolute', top: 0, left: 0, bottom: 0, width: '8px', ...(rail.startsWith('linear') ? { backgroundImage: rail } : { backgroundColor: rail }) } })]
              : []),
            h('div', {
              style: { display: 'flex', flexDirection: 'column', flexGrow: 1, padding: '44px 48px 40px 52px' },
              children: [
                h('div', {
                  style: { display: 'flex', alignItems: 'center' },
                  children: [
                    logo
                      ? h('img', { src: logo, width: 120, height: 120, style: { borderRadius: '28px', objectFit: 'cover', border: `1px solid ${LINE}` } })
                      : h('div', {
                          style: { width: '120px', height: '120px', borderRadius: '28px', background: paid ? '#ede9fe' : '#fff7ed', color: paid ? '#6d28d9' : '#c2410c', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '60px', fontWeight: 800 },
                          children: initial,
                        }),
                    h('div', {
                      // Fixed width so long names wrap instead of pushing the vote box off the card.
                      style: { display: 'flex', flexDirection: 'column', marginLeft: '32px', width: '700px' },
                      children: [
                        h('div', { style: { display: 'flex', fontSize: `${nameSize}px`, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.08 }, children: nameText }),
                        h('div', { style: { display: 'flex', fontSize: '24px', color: SUBTLE, marginTop: '10px' }, children: clip(category, 30) }),
                      ],
                    }),
                    h('div', {
                      style: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '104px', height: '112px', borderRadius: '22px', border: `2px solid ${LINE}`, background: '#ffffff', marginLeft: '24px', flexShrink: 0 },
                      children: [
                        h('svg', { width: 30, height: 22, viewBox: '0 0 14 10', children: [h('path', { d: 'M7 1l6 8H1z', fill: '#c2410c' })] }),
                        h('div', { style: { display: 'flex', fontSize: '34px', fontWeight: 800, marginTop: '6px' }, children: String(votes) }),
                      ],
                    }),
                  ],
                }),
                h('div', { style: { display: 'flex', fontSize: '34px', lineHeight: 1.35, color: MUTED, marginTop: '34px' }, children: clip(tagline, 110) }),
                h('div', { style: { display: 'flex', gap: '12px', marginTop: 'auto' }, children: badges.length ? badges : [pill('Launched on SubmitHunt', { background: '#f9fafb', color: MUTED, border: `1px solid ${LINE}` })] }),
              ],
            }),
          ],
        }),
      ],
    });

    const image = new ImageResponse(element, { width: 1200, height: 630, fonts, emoji: 'twemoji' });
    const buffer = Buffer.from(await image.arrayBuffer());
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000, immutable');
    res.status(200).send(buffer);
  } catch (err) {
    const fallback = (s && (s.screenshot_url || s.logo_url)) || FALLBACK;
    res.statusCode = 302;
    res.setHeader('Location', fallback);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.end();
  }
}
