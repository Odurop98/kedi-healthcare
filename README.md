# KEDI Healthcare Ghana online shop

A complete shop: public website, customer accounts, administrator dashboard, REST API and PostgreSQL database. It is affiliated with Kayibue Herbal and Alternative Hospital, Accra.

| Part | Folder | Made with | Runs on |
|---|---|---|---|
| Website and dashboard | `frontend/` | HTML, CSS, JavaScript modules, Bootstrap 5 | GitHub Pages |
| API | `backend/` | Node.js, Express 5 | Render or Railway |
| Database | `backend/migrations/` | PostgreSQL | Render or Railway |
| Page editor | `frontend/src/cms/` | Decap CMS | GitHub Pages, with sign-in through the API |

## Read next

- [ADMIN_GUIDE.md](ADMIN_GUIDE.md): how to run the shop day to day. For the shop owner.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): GitHub, hosting, domain, DNS, Paystack, email and backups.
- [docs/BEFORE_LAUNCH.md](docs/BEFORE_LAUNCH.md): everything the business must confirm or supply first.
- [docs/API.md](docs/API.md): every API address.

## Run it on your computer

You need Node.js 22 or newer, and Docker (or your own PostgreSQL).

```bash
docker compose up -d                       # 1. start PostgreSQL

cd backend                                 # 2. start the API
cp .env.example .env                       #    then fill in ADMIN_EMAIL and ADMIN_PASSWORD
npm install
npm run migrate
npm run seed
npm run dev                                #    http://localhost:4000

cd ../frontend                             # 3. in a second terminal, start the website
API_URL=http://localhost:4000 npm run dev  #    http://localhost:8080 and http://localhost:8080/admin/
```

On Windows PowerShell, write step 3 as `$env:API_URL="http://localhost:4000"; npm run dev`.

To try buying something, set `SEED_TEST_STOCK=20` in `.env` before `npm run seed`, or add stock in the dashboard. Products start with no stock because the real count is not known.

## Two ways to run

1. **Website only.** Publish `frontend/` with no `API_URL`. Customers browse, fill a cart and send the order on WhatsApp. Nothing is recorded, and accounts, online payment and the dashboard stay off. Good for a first launch.
2. **Full shop.** Run the API and set `API_URL`. Everything works. If the API stops answering, the website goes back to WhatsApp ordering by itself.

## How payment stays safe

1. The browser sends only product codes and quantities. The API reads prices and stock from PostgreSQL.
2. The API locks the stock, saves a `PENDING` order, and opens a Paystack transaction in pesewas.
3. The customer pays on Paystack's own page.
4. An order becomes `PAID` only after a signed webhook, or after the API itself asks Paystack. The browser cannot do it.
5. The reference, amount and currency must all match. A wrong amount is flagged for an administrator.
6. The same message can arrive many times. It counts once.
7. Unpaid orders expire and give the stock back. The API asks Paystack one last time before it does that.

Secret keys are read only by the API, from environment variables. With `PAYSTACK_MODE=live` the server refuses to start unless the key is a live key and `PAYSTACK_LIVE_CONFIRMED=yes`.

## Commands

| Folder | Command | What it does |
|---|---|---|
| backend | `npm test` | 27 tests against a real, temporary PostgreSQL database. Set `TEST_DATABASE_URL` first |
| backend | `npm run migrate` | Applies new database changes |
| backend | `npm run seed` | Loads the starting catalogue. Safe to repeat |
| backend | `npm run admin:create` | Adds an administrator, or resets a password |
| backend | `scripts/backup.sh` | Copies the database to a file |
| frontend | `npm run build` | Makes the website in `frontend/dist` |
| frontend | `npm run check` | Looks for broken links, missing pictures and missing icons |
| frontend | `npm run images -- --i-have-permission` | Downloads the official product pictures |

## Where things are

```
backend/
  migrations/        database tables, constraints and indexes
  src/routes/        API addresses: public, account, admin, webhooks, cms
  src/services/      orders, payments, inventory, reports, notifications
  src/providers/     Paystack and Hubtel
  test/              automated tests
frontend/
  src/pages/         one file for each page
  src/partials/      the header and footer shared by every page
  src/assets/        styles, scripts, fonts, pictures
  src/admin/         the dashboard
  src/cms/           the page editor settings
  content/           page text, edited in the page editor
  data/              starting products, categories and contact details
  build.js           joins everything into frontend/dist
.github/workflows/   publish the website, run tests, back up the database
render.yaml          hosting on Render
Dockerfile, railway.json   hosting on Railway
```

To change colours, edit the first lines of `frontend/src/assets/css/style.css`. To use the official KEDI logo, replace `frontend/src/assets/images/brand/icon.svg`.
