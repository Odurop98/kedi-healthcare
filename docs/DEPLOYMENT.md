# Deployment

Do the parts in order. Part 1 alone gives you a working website with WhatsApp ordering.

## 1. Website on GitHub Pages

1. Create a repository on GitHub, for example `kedi-healthcare`. GitHub Pages is free for public repositories. A private one needs a paid plan.
2. Send the code:
   ```bash
   cd kedi-healthcare
   git init -b main
   git add .
   git commit -m "KEDI Healthcare Ghana online shop"
   git remote add origin https://github.com/YOUR-NAME/kedi-healthcare.git
   git push -u origin main
   ```
3. On GitHub open **Settings, Pages**. Under **Source** choose **GitHub Actions**.
4. Open **Actions, Publish website, Run workflow**. After it finishes, the site is at `https://YOUR-NAME.github.io/kedi-healthcare/`.

The address works with the `/kedi-healthcare/` part. No code changes are needed.

## 2. API and database

### Render

1. Open [render.com](https://render.com), choose **New, Blueprint** and pick your repository. Render reads `render.yaml`.
2. Fill in the values it asks for:

   | Name | Value |
   |---|---|
   | `SITE_URL` | `https://YOUR-NAME.github.io/kedi-healthcare` or your domain, with no slash at the end |
   | `CORS_ORIGINS` | The same address without the folder: `https://YOUR-NAME.github.io`. With a domain, list both forms: `https://www.example.com,https://example.com` |
   | `API_URL` | `https://kedi-api.onrender.com`, or `https://api.example.com` after part 3 |
   | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Your first sign-in. You choose a new password straight away |
   | Others | Leave empty for now |
3. Wait for **Live**, then open `https://YOUR-API/api/health`. It should show `{"status":"ok"}`.

### Railway

1. Create a project, add **PostgreSQL**, then add your GitHub repository. Railway uses the `Dockerfile`.
2. Under **Variables** add `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`, `NODE_ENV` = `production`, `TRUST_PROXY` = `1`, and the values in the table above.
3. Under **Settings, Networking** generate a domain, and use it as `API_URL`.

Each start applies database changes and loads the catalogue the first time.

### Connect the website

On GitHub open **Settings, Secrets and variables, Actions, Variables**. Add `API_URL` with the API address. Run **Publish website** again. The dashboard is at `/admin/`.

### TRUST_PROXY

The API limits repeated sign-in attempts for each visitor, so it must see the visitor's real address. Open **Dashboard, Settings, Connections** and compare the address shown with the one that a "what is my IP" website gives you. If they differ, raise `TRUST_PROXY` by 1 and look again. Do not set it higher than needed.

## 3. Your own domain

This uses `www.example.com` for the website and `api.example.com` for the API. Add these records where you bought the domain:

| Type | Name | Value |
|---|---|---|
| CNAME | `www` | `YOUR-NAME.github.io` |
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| CNAME | `api` | The address that Render or Railway gives you |

Check the four A addresses against GitHub's page "Managing a custom domain for your GitHub Pages site" in case they have changed.

1. On GitHub, **Settings, Pages, Custom domain**: enter `www.example.com` and save.
2. Add the Actions variable `CUSTOM_DOMAIN` with `www.example.com`. The build then writes the `CNAME` file and uses the new address for canonical links, the sitemap and sharing.
3. On Render or Railway add `api.example.com` as a custom domain of the API.
4. On the API change `SITE_URL`, `API_URL` and `CORS_ORIGINS`. Change the `API_URL` variable on GitHub.
5. Run **Publish website**.
6. When GitHub shows that the domain is ready, tick **Enforce HTTPS**. DNS can take up to a day.

**Test:** open `http://example.com`. It should end at `https://www.example.com`. Open a product page, add it to the cart, and sign in to the dashboard. In a terminal, `nslookup www.example.com` should name `github.io`.

Every address must use `https://`. The server refuses to start live with `http://`.

## 4. Paystack

1. Create a Paystack business account for Ghana. Copy the **test secret key** from **Settings, API Keys and Webhooks**.
2. On the API set `PAYSTACK_MODE=test` and `PAYSTACK_SECRET_KEY=sk_test_...`.
3. In Paystack enter this **test webhook URL**: `https://YOUR-API/api/webhooks/paystack`.
4. Place an order with Paystack's test card or test Mobile Money number. It should become **Paid** in the dashboard.

**Going live.** Do this only after Paystack has approved the business and the merchant agrees:

1. Enter the same address as the **live webhook URL**.
2. Set `PAYSTACK_MODE=live`, `PAYSTACK_SECRET_KEY=sk_live_...` and `PAYSTACK_LIVE_CONFIRMED=yes`.
3. Buy the cheapest product with real money, then refund it.

Never put a secret key in the website, in GitHub files or in a chat. If one leaks, make a new key in Paystack at once.

## 5. Photos, email and the page editor

**Cloudinary.** Copy the cloud name, API key and API secret into the three `CLOUDINARY_` values.

**Email.** Create a [Resend](https://resend.com) account, verify your domain, then set `RESEND_API_KEY` and `MAIL_FROM`. You can use `SMTP_URL` instead, but some hosting plans block SMTP.

**Page editor.**
1. On GitHub open **Settings, Developer settings, OAuth Apps, New OAuth App**.
2. Homepage: the website address. Callback: `https://YOUR-API/api/cms/callback`.
3. Put the client ID and secret into `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` on the API.
4. Open `/cms/` on the website. Only people with write access to the repository can save. Each save publishes the site again in a few minutes.

## 6. Backups

- Paid Render and Railway databases can keep their own backups. Check that this is on for your plan.
- `backup.yml` makes a second, encrypted copy every night. Keep the repository private if you use it. Add two Actions **secrets**: `BACKUP_DATABASE_URL` (the external database address) and `BACKUP_PASSPHRASE` (a long password that you also store offline). The database must accept connections from GitHub, so on Render you would have to change `ipAllowList`, which makes the database reachable from the internet with its password. If you do not want that, use the host's own backups.

**Open a backup:**
```bash
gpg --output kedi.dump --decrypt kedi.dump.gpg
createdb kedi_restored
pg_restore --no-owner --dbname=kedi_restored kedi.dump
```
Practise this once before you need it.

## 7. Updates

- Push to `main`. GitHub runs the tests and publishes the website. Render or Railway restarts the API.
- Product changes in the dashboard show on the website at once. The pages that Google reads are rebuilt every night. To rebuild now, run **Publish website**. GitHub pauses nightly runs after 60 days without a commit in a public repository, so press the button if that happens.
- For a database change, add a new file such as `backend/migrations/003_add_something.sql`. Never edit an old one.

## If something is wrong

| You see | Do this |
|---|---|
| "We cannot reach the shop right now" | Open `/api/health` on the API. Check that `CORS_ORIGINS` has the exact website address with no folder |
| The server stops at start | Read its log. It lists each missing or wrong value |
| Orders stay Pending after payment | Check the webhook address in Paystack. In **Dashboard, Payments**, press **Check again** |
| The page editor does not sign in | The callback address must match exactly. Allow pop-ups |
| Locked out of the dashboard | Set `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `DATABASE_URL`, then run `npm run admin:create` in `backend/` |
