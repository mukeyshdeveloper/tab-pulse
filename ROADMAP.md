# ROADMAP.md — Tab Pulse

Last updated: July 1, 2026

Growth and monetization plan for Tab Pulse. One product, one brand — grow the
free extension, monetize with **Tab Pulse Pro**.

---

## Strategy

```
Free Tab Pulse  →  users, reviews, trust, word of mouth
       ↓
Tab Pulse Pro   →  $2.99/mo or $29/yr (target pricing)
       ↓
Pulse suite     →  optional add-ons bundled into Pro (Focus, Sessions)
```

- **Do not** split into unrelated paid extensions before Pro ships.
- **Do not** add ads or sell browsing data — privacy is the growth hook.
- **Do** keep today's popup and core tracking free forever.

---

## Free vs Pro

### Free (forever)

Core tracking and dashboard — the store hook and review engine.

- Tab open/close counts + toolbar badge
- Today's popup snapshot (rings chart, top sites, quick stats)
- Dashboard: today, this week, this month, custom ranges
- Active time per domain, visits, peak concurrent tabs
- Built-in category chart, insights, exclude list
- Close tabs per domain (user-initiated)
- CSV export for selected range
- Tab Budget (soft open-tab limit + badge nudge)
- Clear all data, 100% local storage

### Free limits (gentle — introduced with Pro launch)

- History retention: **last 90 days** (older daily buckets pruned)
- JSON export: moves to Pro (CSV stays free)

### Tab Pulse Pro

Target: **$2.99/month** or **$29/year**.

| Feature | Notes |
|---------|--------|
| Unlimited history | No 90-day pruning |
| JSON + PDF export | CSV remains free |
| Custom category rules | Override built-in local mapping |
| Daily/weekly site limits | Soft caps per domain or per day |
| Limit alerts | Local `notifications` permission when 80%/100% hit |
| Goals & streaks | e.g. "stay under 20 tabs/day" |
| Scheduled local digest | Weekly summary via local notification |
| Idle tab cleanup | Close tabs inactive for N days (user-configured) |
| Dashboard themes | Layout/color variants (low-effort perk) |

### Billing (v1)

- **Gumroad or Lemon Squeezy** license key entered in dashboard settings
- Validation request sends **license key only** — no browsing data
- Privacy policy updated to disclose license checks
- Optional later: Stripe + landing page on `mukeyshdeveloper.github.io`

---

## Phases

### Phase 0 — Launch (now → store approval)

**Goal:** Get v1.0 live and collecting reviews.

- [x] Host privacy policy at `https://mukeyshdeveloper.github.io/tab-pulse/`
- [x] Link hosted policy from welcome page and dashboard footer
- [ ] Chrome Web Store listing live (screenshots, contact email verified)
- [ ] Manual smoke test in Chrome (install, tracking, idle, clear data)
- [ ] First blog post on GitHub Pages (privacy + how active time works)

### Phase 1 — Month 1 (growth)

**Goal:** 500–1,000 installs, 10+ store reviews.

- Store SEO: keywords in title/description (tab tracker, screen time, local, privacy)
- 5 screenshots with short captions
- In-dashboard "Pro coming soon" or waitlist link (no paywall yet)
- Share: Product Hunt, r/chrome_extensions, r/productivity, Show HN
- Public GitHub README with install link

### Phase 2 — Month 2 (Tab Pulse Pro v1)

**Goal:** Ship paid tier; validate willingness to pay.

**Build order:**

1. `settings.pro` + license key field in dashboard
2. 90-day history retention cap for free users
3. Site/day time limits + local notifications (`notifications` permission)
4. License validation (Gumroad/Lemon Squeezy webhook or API)
5. Pro unlock UI (subtle upgrade prompts, not nag screens)

**Success metric:** 2–5% of active users convert → ~$60–150/mo at 1k installs.

### Phase 3 — Month 3 (Pro depth)

**Goal:** Increase Pro value and retention.

- Custom category rules
- Goals & streaks
- PDF export
- Weekly local digest notification
- Idle tab auto-close (optional, user-enabled)

### Phase 4 — Q2 2026+ (Pulse suite)

**Goal:** Bundle more value into Pro; avoid separate competing apps.

| Add-on | Status | Pro bundle? |
|--------|--------|-------------|
| Tab Pulse Focus (limits + snooze) | Planned | Yes — core Pro |
| Pulse Sessions (save/restore tab sets) | Planned | Include in Pro |
| Tab Budget (max open tabs nudge) | Shipped free (v1.3) | Free teaser; keep free |

Only ship a **standalone** extension if Pro bundle doesn't cover the use case.

---

## Growth tactics

| Channel | Action |
|---------|--------|
| Chrome Web Store | Reviews, screenshots, keyword-rich description |
| GitHub Pages | Blog posts, privacy story, Pro landing page |
| Reddit / PH / HN | Privacy-first angle vs cloud trackers |
| In-extension | Footer upgrade link; after 30 days: "Unlock unlimited history" |
| Open source | Public repo; core free, Pro paid (open-core model) |

---

## Explicitly not on the roadmap

- Ads or affiliate tracking in the extension
- Selling or sharing browsing data (including "anonymous" analytics)
- Default cloud sync (opt-in only if ever built)
- Incognito tracking without separate explicit opt-in
- Paywalling today's popup or basic tab counts

---

## Success targets (90 days)

| Metric | Target |
|--------|--------|
| Installs | 1,000+ |
| Store rating | 4.5+ stars |
| Pro subscribers | 20–50 |
| MRR | $60–150 |

Adjust pricing up only after conversion data supports it.