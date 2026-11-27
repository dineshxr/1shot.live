import { html } from 'htm/preact';
import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { auth } from './lib/auth.js';
import { Footer } from './components/footer.js';
import { DrComparison } from './components/dr-comparison.js';
import { supabaseClient } from './lib/supabase-client.js';

// Make hooks available globally
window.useState = useState;
window.useEffect = useEffect;
window.html = html;

// Calendar dates are launch days on the America/New_York clock (launches go
// live at 8 AM ET). Dates are handled as YYYY-MM-DD strings anchored at UTC noon
// so the weekday never drifts with the visitor's timezone.
const etToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (ymd) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const fmtDay = (ymd, opts) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

// Next `count` launch weekdays starting tomorrow (today's launches already went live).
const upcomingWeekdays = (count) => {
  const out = [];
  let d = addDays(etToday(), 1);
  while (out.length < count) {
    const wd = weekday(d);
    if (wd >= 1 && wd <= 5) out.push(d);
    d = addDays(d, 1);
  }
  return out;
};

// Live free-slot fill for the next 10 launch days (get_free_slot_calendar:
// per-day capacity and how many of the open slots don't need the badge), plus
// the next Premium day and the next no-badge free day.
const useLaunchCalendar = () => {
  const [state, setState] = useState({ loading: true, days: upcomingWeekdays(10).map((date) => ({ date })), premiumDate: null, freeDate: null });
  useEffect(() => {
    let cancelled = false;
    const supabase = supabaseClient();
    Promise.all([
      supabase.rpc('get_free_slot_calendar', { p_from: upcomingWeekdays(1)[0], p_count: 10 })
        .then(({ data, error }) => (!error && Array.isArray(data) && data.length ? data : null), () => null),
      supabase.rpc('get_next_launch_date', { plan_type: 'premium' }).then(({ data }) => data || null, () => null),
      supabase.rpc('get_next_launch_date', { plan_type: 'free' }).then(({ data }) => data || null, () => null),
    ]).then(([rows, premiumDate, freeDate]) => {
      if (cancelled) return;
      const days = rows
        ? rows.map((r) => ({ date: r.launch_date, cap: r.total_cap, taken: r.free_count, left: r.free_slots_remaining, skipLeft: r.skip_slots_remaining }))
        : upcomingWeekdays(10).map((date) => ({ date }));
      setState({ loading: false, days, premiumDate, freeDate });
    });
    return () => { cancelled = true; };
  }, []);
  return state;
};

const Feature = ({ children, strong = false, tone = 'gray' }) => html`
  <li class="flex items-start gap-2.5">
    <i class=${`fas fa-check mt-1 text-[11px] ${tone === 'violet' ? 'text-violet-600' : tone === 'green' ? 'text-emerald-600' : 'text-gray-400'}`}></i>
    <span class=${strong ? 'text-gray-900 font-semibold' : 'text-gray-700'}>${children}</span>
  </li>
`;

// The free-slot calendar: one cell per launch day, six pips per day.
// Free launches without a verified badge start at least a week out (same rule
// as the submit form and get_next_launch_date('free')).
const badgeOnlyUntil = () => addDays(etToday(), 7);

const SlotCalendar = ({ days, loading }) => html`
  <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
    ${days.map((d) => {
      const known = !loading && d.cap != null;
      const cap = known ? d.cap : 10;
      const taken = known ? Math.min(cap, d.taken) : 0;
      // Open slots a maker WITHOUT the badge can take: none inside the first
      // week, otherwise the day's remaining no-backlink slots.
      const openToAll = known ? (d.date < badgeOnlyUntil() ? 0 : Math.min(d.skipLeft, d.left)) : 0;
      const badgeOnly = known ? d.left - openToAll : 0;
      const full = known && d.left === 0;
      return html`
        <div key=${d.date} class=${`rounded-xl border border-gray-200 p-3 ${full ? 'bg-gray-50' : 'bg-white'}`}>
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-sm font-semibold text-gray-900">${fmtDay(d.date, { weekday: 'short' })}</span>
            <span class="text-xs text-gray-500 tabular-nums">${fmtDay(d.date, { month: 'short', day: 'numeric' })}</span>
          </div>
          <div class="flex gap-0.5 mt-2.5" aria-hidden="true">
            ${Array.from({ length: cap }, (_, i) => html`
              <span class=${`h-2 flex-1 rounded-full ${!known ? 'bg-gray-100' : i < taken ? 'bg-gray-800' : i < taken + openToAll ? 'bg-emerald-300' : 'bg-amber-300'}`}></span>
            `)}
          </div>
          <p class=${`text-xs mt-2 ${!known ? 'text-gray-400' : full ? 'text-gray-500' : openToAll > 0 ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}`}>
            ${!known ? 'Checking…' : full ? 'Full' : openToAll > 0
              ? `${d.left} left · ${openToAll} without badge`
              : html`<i class="fas fa-lock text-[10px] mr-1"></i>${d.left} left · badge only`}
          </p>
        </div>
      `;
    })}
  </div>
`;

// What paid placement looks like in the feed — built from the same row
// classes as the homepage (src/style.css .sh-board / .sh-row).
const ListingPreview = () => html`
  <div class="sh-board text-left" aria-label="Example of a Premium listing in the feed">
    <div class="sh-row sh-row--premium">
      <div class="flex items-center gap-3 sm:gap-4">
        <div class="sh-rank"><span class="text-violet-500"><i class="fas fa-thumbtack text-[11px]"></i></span></div>
        <div class="w-11 h-11 rounded-xl bg-violet-100 ring-1 ring-violet-200 flex items-center justify-center text-violet-700 font-semibold">Y</div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="font-semibold text-gray-900 truncate">Your product</span>
            <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" aria-label="Premium launch"><path fill="#7c3aed" d="M22.5 12c0-1.47-.81-2.75-2.01-3.42.32-1.3-.02-2.72-1.03-3.73s-2.43-1.35-3.73-1.03C15.03.81 13.75 0 12 0S8.97.81 8.27 2.79c-1.3-.32-2.72.02-3.73 1.03S3.19 6.25 3.51 7.55C2.31 8.22 1.5 9.5 1.5 12s.81 2.75 2.01 3.42c-.32 1.3.02 2.72 1.03 3.73s2.43 1.35 3.73 1.03C8.97 22.19 10.25 24 12 24s3.03-.81 3.73-2.79c1.3.32 2.72-.02 3.73-1.03s1.35-2.43 1.03-3.73C21.69 14.75 22.5 13.47 22.5 12z"/><path fill="#fff" d="M10.62 15.53l-3.15-3.15 1.32-1.32 1.83 1.83 4.55-4.55 1.32 1.33z"/></svg>
          </div>
          <p class="text-sm text-gray-600 truncate">Pinned above the daily launches for 14 days</p>
        </div>
      </div>
    </div>
    <div class="sh-row">
      <div class="flex items-center gap-3 sm:gap-4">
        <div class="sh-rank"><span>#4</span></div>
        <div class="w-11 h-11 rounded-xl bg-gray-100 ring-1 ring-gray-200"></div>
        <div class="flex-1 min-w-0">
          <span class="font-semibold text-gray-400">Free launch</span>
          <p class="text-sm text-gray-400 truncate">Listed in its launch day, ranked by upvotes</p>
        </div>
      </div>
    </div>
  </div>
`;

const PricingPage = () => {
  const [user, setUser] = useState(null);
  const calendar = useLaunchCalendar();

  useEffect(() => {
    const unsubscribe = auth.subscribe((authState) => {
      setUser(authState.user);
    });

    const currentAuthState = auth.getAuthState();
    setUser(currentAuthState.user);

    return unsubscribe;
  }, []);

  return html`
    <div class="min-h-screen flex flex-col" style="background-color: var(--sh-bg);">
      <!-- Header -->
      <header class="sticky top-0 z-40 bg-white/85 backdrop-blur border-b border-gray-200">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div class="flex h-16 items-center justify-between gap-4">
            <a href="/" class="flex items-center gap-2">
              <img src="/src/sh-logo.png" alt="SubmitHunt" class="w-8 h-8 rounded-md" />
              <span class="text-base font-semibold tracking-tight text-gray-900">SubmitHunt</span>
            </a>
            <nav class="hidden md:flex items-center gap-1 text-sm">
              <a href="/" class="px-3 py-1.5 rounded-lg text-gray-700 hover:bg-gray-100">Discover</a>
              <a href="/blog" class="px-3 py-1.5 rounded-lg text-gray-700 hover:bg-gray-100">Blog</a>
              <a href="/pricing" class="px-3 py-1.5 rounded-lg text-gray-900 bg-gray-100">Pricing</a>
              <a href="/featured" class="px-3 py-1.5 rounded-lg text-gray-700 hover:bg-gray-100">Featured</a>
            </nav>
            <div class="flex items-center gap-2">
              <a href="/submit" class="sh-btn-primary">
                <i class="fas fa-plus text-xs"></i><span>Submit</span>
              </a>
            </div>
          </div>
        </div>
      </header>

      <!-- Main Content -->
      <main class="flex-1 py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
        <div class="max-w-6xl mx-auto">
          <!-- Page Header -->
          <div class="max-w-5xl mx-auto mb-10">
            <h1 class="text-4xl sm:text-5xl font-semibold tracking-tight text-gray-900">Pricing</h1>
            <p class="text-lg text-gray-500 mt-3 max-w-2xl">Launch free in the daily queue, or pay once to skip it. No subscriptions.</p>
            <div class="mt-6 flex flex-wrap gap-2 text-sm">
              <span class="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-gray-700">
                <span class=${`w-2 h-2 rounded-full ${calendar.loading ? 'bg-gray-300' : calendar.freeDate ? 'bg-emerald-500' : 'bg-gray-400'}`}></span>
                ${calendar.loading ? 'Checking free slots…' : calendar.freeDate ? html`Free launches from <strong class="font-semibold text-gray-900">${fmtDay(calendar.freeDate, { weekday: 'short', month: 'short', day: 'numeric' })}</strong>` : 'Free slots are full for the next few weeks'}
              </span>
              <span class="inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-violet-900">
                <i class="fas fa-bolt text-[11px] text-violet-500"></i>
                ${calendar.premiumDate ? html`Premium launches <strong class="font-semibold">${fmtDay(calendar.premiumDate, { weekday: 'short', month: 'short', day: 'numeric' })}</strong>` : 'Premium launches on the next weekday'}
              </span>
            </div>
          </div>

          <!-- Plans -->
          <div class="grid md:grid-cols-3 gap-5 max-w-5xl mx-auto items-stretch">

            <!-- Free -->
            <div class="bg-white rounded-2xl border border-gray-200 p-7 flex flex-col">
              <h2 class="text-lg font-semibold text-gray-900">Free launch</h2>
              <p class="text-sm text-gray-500 mt-1">Wait for a free slot in the daily queue.</p>
              <div class="mt-5 flex items-baseline gap-1.5">
                <span class="text-4xl font-semibold tracking-tight text-gray-900">$0</span>
              </div>
              <ul class="space-y-3 mt-6 mb-8 text-sm flex-1">
                <${Feature}>Live on homepage for 7 days<//>
                <${Feature}>Medal if you finish in the day's top 3<//>
                <${Feature}>Indexable listing page<//>
                <${Feature}>Category, tag, and search visibility<//>
                <${Feature}>Editorial review<//>
                <${Feature} tone="green">Dofollow backlink with our badge<a href="#backlink-note" class="no-underline text-gray-500">*</a><//>
                <li class="flex items-start gap-2.5">
                  <i class="fas fa-clock mt-1 text-[11px] text-amber-500"></i>
                  <span class="text-amber-700">Without the badge: at least a week out, and 5 of the 10 daily slots</span>
                </li>
              </ul>
              <a href="/submit" class="block w-full text-center py-2.5 px-4 border border-gray-300 rounded-xl text-gray-900 font-medium text-sm hover:bg-gray-50 transition-colors">
                Launch free
              </a>
            </div>

            <!-- Premium -->
            <div class="relative bg-white rounded-2xl border border-violet-300 ring-1 ring-violet-200 p-7 flex flex-col overflow-hidden" style="background-image: linear-gradient(180deg, rgba(139,92,246,0.07), rgba(139,92,246,0) 45%);">
              <span class="absolute inset-x-0 top-0 h-1 bg-violet-500" aria-hidden="true"></span>
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-lg font-semibold text-gray-900">Premium launch</h2>
                <span class="text-xs font-medium text-violet-700 bg-violet-100 rounded-full px-2.5 py-0.5">Most popular</span>
              </div>
              <p class="text-sm text-gray-500 mt-1">Skip the queue and stay pinned for two weeks.</p>
              <div class="mt-5 flex items-baseline gap-1.5">
                <span class="text-4xl font-semibold tracking-tight text-gray-900">$20</span>
                <span class="text-sm text-gray-500">per launch</span>
              </div>
              <ul class="space-y-3 mt-6 mb-8 text-sm flex-1">
                <${Feature} tone="violet" strong>Skip the queue — pick any weekday<//>
                <${Feature} tone="violet" strong>Pinned above daily launches for 14 days<//>
                <${Feature} tone="violet">Violet Premium check on your listing<//>
                <${Feature} tone="violet">Live on homepage for 14 days<//>
                <${Feature} tone="green">Guaranteed dofollow backlink, no badge needed<//>
                <${Feature} tone="violet">Featured in our newsletter<//>
                <${Feature} tone="violet">Medal if you finish in the day's top 3<//>
              </ul>
              <a href="/submit?plan=premium" class="block w-full text-center py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-semibold text-sm transition-colors">
                Choose Premium — $20
              </a>
            </div>

            <!-- Featured -->
            <div class="relative bg-white rounded-2xl border border-gray-200 p-7 flex flex-col overflow-hidden">
              <span class="absolute inset-x-0 top-0 h-1 sh-featured-rail" aria-hidden="true"></span>
              <h2 class="text-lg font-semibold text-gray-900">Featured spot</h2>
              <p class="text-sm text-gray-500 mt-1">The top of the homepage for a week.</p>
              <div class="mt-5 flex items-baseline gap-1.5">
                <span class="text-4xl font-semibold tracking-tight text-gray-900">$50</span>
                <span class="text-sm text-gray-500">one-time</span>
              </div>
              <ul class="space-y-3 mt-6 mb-8 text-sm flex-1">
                <${Feature} strong>Pinned first, above Premium, for 7 days<//>
                <${Feature}>Animated color highlight on your listing<//>
                <${Feature}>High visibility to daily visitors<//>
                <${Feature}>Indexable listing page<//>
                <${Feature} tone="green">Guaranteed dofollow backlink, no badge needed<//>
                <${Feature}>One-time payment, no subscription<//>
              </ul>
              <a href="/submit?plan=featured" class="block w-full text-center py-2.5 px-4 bg-gray-900 text-white rounded-xl font-medium text-sm hover:bg-gray-800 transition-colors">
                Choose Featured — $50
              </a>
            </div>
          </div>

          <!-- Free plan backlink footnote -->
          <p id="backlink-note" class="mt-6 max-w-3xl mx-auto text-center text-xs text-gray-500 leading-relaxed">
            <span class="text-gray-400">*</span> On the free plan, the dofollow backlink requires adding our SubmitHunt badge with a do-follow link back to the directory on your site. Skip the badge and you still launch — your backlink just stays nofollow. Premium and Featured include a guaranteed dofollow backlink with no badge required.
          </p>

          <!-- Live free-slot calendar -->
          <section class="max-w-5xl mx-auto mt-16" aria-labelledby="slots-heading">
            <div class="flex flex-wrap items-end justify-between gap-4 mb-5">
              <div>
                <h2 id="slots-heading" class="text-2xl font-semibold tracking-tight text-gray-900">Free launch slots</h2>
                <p class="text-sm text-gray-500 mt-1 max-w-xl">From Dec 4, ten free launches go live each weekday at 8 AM ET. Five are open to everyone and five are for makers with the SubmitHunt badge. Without the badge, free launches also start at least a week out. Premium and Featured never wait for a free slot.</p>
              </div>
              <a href="/submit?plan=premium" class="inline-flex items-center gap-2 rounded-xl border border-violet-300 bg-white px-4 py-2 text-sm font-semibold text-violet-700 hover:bg-violet-50 transition-colors">
                <i class="fas fa-bolt text-xs"></i> Skip the queue
              </a>
            </div>
            <${SlotCalendar} days=${calendar.days} loading=${calendar.loading} />
            <div class="flex flex-wrap gap-4 mt-3 text-xs text-gray-500">
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-2 rounded-full bg-gray-800"></span> Taken</span>
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-2 rounded-full bg-emerald-300"></span> Open to everyone</span>
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-2 rounded-full bg-amber-300"></span> Needs the badge</span>
            </div>
          </section>

          <!-- How paid placement looks in the feed -->
          <section class="max-w-5xl mx-auto mt-16 grid md:grid-cols-2 gap-8 items-center" aria-labelledby="preview-heading">
            <div>
              <h2 id="preview-heading" class="text-2xl font-semibold tracking-tight text-gray-900">Where your launch shows up</h2>
              <p class="text-sm text-gray-500 mt-2 leading-relaxed">Premium launches sit in a pinned strip above the daily boards for 14 days, with a violet check and rail on the row. Featured spots sit above Premium for 7 days. Free launches appear in their launch day, ranked by upvotes, and the day's top 3 earn a medal.</p>
            </div>
            <${ListingPreview} />
          </section>

          <!-- DR before/after -->
          <${DrComparison} />

          <!-- FAQ Section -->
          <div class="mt-20 max-w-3xl mx-auto">
            <h2 class="text-2xl font-semibold tracking-tight text-center text-gray-900 mb-3">Frequently asked questions</h2>
            <p class="text-center text-gray-500 mb-10 text-sm">Anything else? Ping us on X.</p>

            <div class="space-y-3">
              <details class="group bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <summary class="flex items-center justify-between cursor-pointer px-6 py-5 list-none">
                  <h3 class="font-medium text-gray-900">What is a dofollow backlink?</h3>
                  <i class="fas fa-chevron-down text-gray-400 text-xs transition-transform group-open:rotate-180"></i>
                </summary>
                <div class="px-6 pb-5 text-sm text-gray-600 leading-relaxed">
                  A dofollow backlink passes SEO authority from our site (49+ DR) to yours, helping improve your search engine rankings.
                </div>
              </details>

              <details class="group bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <summary class="flex items-center justify-between cursor-pointer px-6 py-5 list-none">
                  <h3 class="font-medium text-gray-900">How long does my listing stay live?</h3>
                  <i class="fas fa-chevron-down text-gray-400 text-xs transition-transform group-open:rotate-180"></i>
                </summary>
                <div class="px-6 pb-5 text-sm text-gray-600 leading-relaxed">
                  Free listings stay live for 7 days, Premium listings for 14 days. Featured spots run for the duration you purchase.
                </div>
              </details>

              <details class="group bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <summary class="flex items-center justify-between cursor-pointer px-6 py-5 list-none">
                  <h3 class="font-medium text-gray-900">Can I submit multiple products?</h3>
                  <i class="fas fa-chevron-down text-gray-400 text-xs transition-transform group-open:rotate-180"></i>
                </summary>
                <div class="px-6 pb-5 text-sm text-gray-600 leading-relaxed">
                  Yes — free users get one free submission. For additional products, choose the Premium plan.
                </div>
              </details>
            </div>
          </div>
        </div>
      </main>

      <${Footer} />
    </div>
  `;
};

document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('app-root');
  if (root) {
    // pricing.html's static #ssr-root is for crawlers without JavaScript; remove it so nothing renders twice.
    const ssrRoot = document.getElementById('ssr-root');
    if (ssrRoot) ssrRoot.remove();
    render(html`<${PricingPage} />`, root);
  }
});
