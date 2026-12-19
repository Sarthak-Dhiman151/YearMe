# YearMe

A responsive, anonymous community scorecard for the years 1700–2026, with historical century windows and a current 2000–2026 window. Built with Vite, React, TypeScript, Supabase Auth/Database/Edge Functions, Cloudflare Turnstile, and GitHub Pages.

YearMe starts with **no seeded votes, comments, scores, or historical events**. The empty historical event file is yours to populate after verification. Per-year scores are visible to everyone once they have at least five real votes; decade averages use only the real votes in that decade.

## Quick start

### 1. Install and run the site locally

```bash
npm install
cp .env.example .env.local
```

Create the Supabase project and Cloudflare Turnstile keys described below, then fill in `.env.local` with the **public** Supabase URL, public/publishable (or legacy anon) key, and Turnstile site key. Then:

```bash
npm run dev
```

Open the local URL Vite prints. Without Supabase configured, the site still runs as an empty preview and clearly indicates that submissions are disabled.

### 2. Create and configure Supabase

1. Create a Supabase project at [supabase.com](https://supabase.com/) and save its project URL and public/publishable key.
2. In **Authentication → Sign In / Providers**, enable **Anonymous Sign-Ins**. Email and phone sign-in are not needed.
3. Open **SQL Editor** and run the SQL files in `supabase/migrations/` in timestamp order: [`20261214000000_yearme_schema.sql`](supabase/migrations/20261214000000_yearme_schema.sql), [`20261214010000_five_point_rating_scale.sql`](supabase/migrations/20261214010000_five_point_rating_scale.sql), [`20261214020000_public_decade_averages.sql`](supabase/migrations/20261214020000_public_decade_averages.sql), and [`20261214030000_expand_year_history.sql`](supabase/migrations/20261214030000_expand_year_history.sql). They create the schema, upgrade earlier 1–10 installations to the shared 1–5 scale, make five-vote averages public, and expand supported years back to 1700. You can also apply them with Supabase CLI migrations after linking the project.
4. Create a Cloudflare Turnstile widget for your local and deployed site hostnames. Put only its **site key** in `VITE_TURNSTILE_SITE_KEY`; the secret key is server-only.
5. Install the Supabase CLI, then link your project from the repository root:

   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   ```

6. Set the Edge Function secrets. Use a new random HMAC key for rate-limit fingerprints; never reuse the Turnstile secret or commit any of these values:

   ```bash
   npx supabase secrets set \
     TURNSTILE_SECRET_KEY='YOUR_TURNSTILE_SECRET' \
     RATE_LIMIT_HMAC_SECRET="$(openssl rand -hex 32)" \
     TURNSTILE_ALLOWED_HOSTNAMES='localhost,yourname.github.io'
   ```

   Add your actual GitHub Pages hostname and any custom domain to the comma-separated hostnames. The Edge Functions use Supabase's injected `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` server environment variables. If your project/runtime does not inject the service-role variable, add it via `supabase secrets set SUPABASE_SERVICE_ROLE_KEY='…'`. **Never** prefix a service-role key with `VITE_`, place it in `.env.local`, or expose it to GitHub Pages.

7. Deploy the three functions:

   ```bash
   npx supabase functions deploy submit-vote
   npx supabase functions deploy submit-comment
   npx supabase functions deploy comment-action
   ```

   The functions verify the signed-in anonymous user, validate single-use Turnstile tokens with Cloudflare, HMAC the request IP in memory, apply user/IP rate limits, then write using the server-only key. Raw IP addresses are not stored or sent to Cloudflare's Siteverify endpoint. The per-user limit is 30 submissions/minute across all actions; the shared-IP fallback is a deliberately high 10,000/hour and is not the primary throttle, so ordinary shared networks are not penalized. Only the HMAC fingerprint is stored in short-lived rate buckets.

### 3. Deploy to GitHub Pages

1. Push the repository to GitHub and open **Settings → Pages**. Choose **GitHub Actions** as the source.
2. The workflow includes this project's **public** Supabase URL and publishable key as defaults; optional repository variables with those names override them. Never put a service-role/secret key in a `VITE_` variable.
3. Create a Cloudflare Turnstile widget for the deployed hostname and add its public site key as the `VITE_TURNSTILE_SITE_KEY` repository variable. Keep the Turnstile secret in Supabase Edge Function secrets, with `TURNSTILE_ALLOWED_HOSTNAMES` set to the site's hostname.
4. The workflow at `.github/workflows/deploy.yml` runs lint, tests, and a production build with `base: '/YearMe/'`, then deploys to Pages after pushes to `main` (or via manual workflow dispatch). YearMe is a single-page dashboard with no client-side routes, so refreshes do not depend on GitHub Pages rewrite rules.

If you rename the GitHub repository, change `base` in `vite.config.ts` to the exact, case-sensitive repository path. The `/YearMe/` base is configured for this repository.

## Editing historical events

Edit [`src/data/events.seed.json`](src/data/events.seed.json). It is intentionally empty. Add only information you have independently verified and cite the source URL for each entry, e.g.:

```json
{
  "year": 1969,
  "events": [
    {
      "month": 7,
      "title": "A sourced event title",
      "source": "https://reliable-source.example/article"
    }
  ]
}
```

No event entries are bundled by default, to avoid presenting unverified historical facts as truth.

## Database and privacy notes

- `year_votes` is unique on `(user_id, year)`; `month_votes` on `(user_id, year, month)`; `year_comments` on `(user_id, year)`. Check constraints enforce the 1700–2026 range, scores 1–5, valid months, and the 280-character comment limit. The dashboard shows one period at a time: 100-year ranges from 1700 onward, plus a current 2000–2026 range.
- Row Level Security is enabled for every table. There are no direct client table policies or client write grants. The browser reads only through authenticated, security-definer aggregate RPCs. The service-role write procedures can be executed only by Edge Functions.
- Per-year average and divisiveness are visible to all anonymous visitors only after five votes; sparse year cells remain marked `?`. Decade averages use the sum and count of all real votes within each decade. Raw vote rows remain unavailable to clients, and the `voted` marker is personalized for the current anonymous session.
- Anonymous auth is not durable identity across cleared browser storage/devices. It enforces one vote/comment per anonymous user ID, not per human being.
- The browser profanity filter is a convenience only; the Edge Function and database procedure repeat validation. Reports are unique per user/comment and comments with five reports are omitted by the read RPC. Review reports and moderate the database as needed.
- `rate_limit_buckets` contains an HMAC fingerprint, never a raw IP. The database includes a cleanup function, `cleanup_rate_limit_buckets()`, restricted to `service_role`; invoke it periodically with Supabase Cron or run it manually to remove stale buckets.
- This project intentionally does not bundle API secrets. Public `VITE_` settings are visible in the static JS by design; service-role and Turnstile secret keys belong only in Supabase Edge Function secrets.

## Useful commands

```bash
npm run dev
npm run lint
npm test
npm run build
npm run check
npm run preview
```
