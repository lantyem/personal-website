# personal-website

Static personal site (papers, presentations, apps, CV) plus an authenticated portfolio tracker with live Yahoo Finance integration.

## Stack

- Static HTML/CSS hosted on **Cloudflare Pages**.
- **Supabase** for Auth + PostgreSQL database (free tier).
- Row Level Security (RLS): users see only their own portfolio holdings; admins can manage profiles and holdings.
- Stock quotes pulled via a Supabase Edge Function proxy for Yahoo Finance (handling CORS and batch lookups).

---

## Setup Instructions for Supabase

If your Supabase project was paused or needs to be reconfigured, follow these steps:

### 1. Create or Restore Your Supabase Project
1. Go to [https://supabase.com](https://supabase.com) and sign in or create a new project.
2. In **Settings → API**, copy your **Project URL** and the public `anon` / `publishable` key.

### 2. Configure the Site
Edit [`assets/config.js`](assets/config.js) with your new credentials:
```js
window.SUPABASE_URL = "https://YOUR-PROJECT-REF.supabase.co";
window.SUPABASE_ANON_KEY = "YOUR-SUPABASE-ANON-KEY";
```

### 3. Run the Database Schema
1. In the Supabase Dashboard, go to **SQL Editor** → **New Query**.
2. Paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. This sets up `profiles`, `holdings`, automatic user profile triggers, and strict RLS security policies.

### 4. Configure Authentication Settings
1. In Supabase Dashboard, go to **Authentication** → **Providers** → **Email**.
2. **Disable "Confirm email"** (since usernames map to synthetic `@tracker.local` emails, users need to sign in immediately without clicking an email confirmation link).
3. (Optional) Set minimum password length (e.g., `4` if you want short PINs).

### 5. Deploy the Stock Price Edge Function
Install the Supabase CLI if not already installed, then deploy the function:
```sh
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase functions deploy stock-price --no-verify-jwt
```

### 6. Create Your Admin Account
1. Visit your site's `/tracker/` page and use **Create an account** to sign up with your username and password/PIN.
2. In Supabase **SQL Editor**, promote your account to admin:
   ```sql
   update public.profiles set role = 'admin' where username = 'YOUR_USERNAME';
   ```
3. Sign out and sign back in. You will now have full admin control to add, update, or delete holdings across all portfolios.

### How to prevent it from ever pausing automatically (if you don't want to visit it weekly):
If you want a truly set-and-forget solution without needing to visit the site or use GitHub actions, you can use a free external cron service like cron-job.org:
1. Create a free account at cron-job.org.
2. Set up a cron job to make a simple HTTP GET request to your Supabase project URL (e.g. https://YOUR-PROJECT-REF.supabase.co/rest/v1/) once every 3 to 5 days, passing your public apikey header or running a lightweight request.
3. That external ping counts as database/API activity and keeps the project permanently unpaused!