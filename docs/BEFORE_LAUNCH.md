# Before you launch

The shop works now, but only the business can confirm or supply these items.

## Confirm

| Item | What is in the shop now | Where to change it |
|---|---|---|
| **Prices of 15 products** | Copied on 16 December 2026 from kedighana.com, which is a distributor's sales page. They may not be your prices | Dashboard, Products |
| **Product text, directions and cautions** | Rewritten in our own words from the same site. Some cautions were made stricter. Compare each one with the printed label | Dashboard, Products |
| **21 products shown as "Ask for price"** | Names and groups come from kedihealth.com. No Ghana price was found. Their own pages were not read, so descriptions are placeholders | Dashboard, Products |
| **Qinghao** | Hidden. KEDI lists it under malaria medicine, and medicines need clearance before online sale | Dashboard, Products |
| **FDA registration numbers** | None were published, so every product says "Being confirmed" | Copy them from the packs |
| **Stock** | Zero for every product, so nothing can be bought until you count it | Dashboard, Inventory |
| **WhatsApp number** | 024 480 9511, which is the WhatsApp link on kayibuehospital.com. That site's header shows a different number, 024 193 4402, that links to 024 480 9511 | Dashboard, Settings, Contact details |
| **Delivery fees and times** | Empty. Customers read "We will confirm the fee with you" | Dashboard, Settings, Delivery |
| **Pick up at the hospital** | Switched on and free. Switch it off if the hospital does not agree | Dashboard, Settings, Delivery |
| **Opening hours** | Not published, so the site says "Please call us before you visit" | Dashboard, Settings, Contact details |
| **Policies** | Sensible drafts, not legal advice. Ask a lawyer to read the privacy, terms and returns pages | Page editor |
| **Logo** | A simple leaf mark, not KEDI's official logo | `frontend/src/assets/images/brand/icon.svg` |
| **Right to sell and to use the KEDI name and photos** | Ask KEDI in writing | Keep the letter |
| **Rules** | Ask Ghana's Food and Drugs Authority what applies to registering, advertising and selling these products online. Ask the Data Protection Commission about registering as a data controller | Keep the certificates |

## Supply

| Account | Needed for | Without it |
|---|---|---|
| GitHub | Website | Required |
| Render or Railway | API and database | The website runs in WhatsApp-only mode |
| Domain name | Your own address | The site uses a github.io address |
| Paystack business account | Online payment | WhatsApp ordering only |
| Cloudinary | Product photos added in the dashboard | Photo upload is off |
| Resend, or an SMTP mailbox | Order emails and password reset | No emails are sent. Alerts still show in the dashboard |
| GitHub OAuth app | Page editor sign-in | Edit the files on github.com |
| Hubtel merchant account | Hubtel payment, optional | Paystack covers cards and Mobile Money |

## Product photos

Every product without a photo shows a drawing, and the product page says that it is an illustration. With KEDI's permission, run `npm run images -- --i-have-permission` in `frontend/`, look at every picture, then commit. You can also upload your own photos in the dashboard.

## Try before you open

- [ ] Place a Paystack order in test mode and see it become Paid in the dashboard
- [ ] Place a WhatsApp order and receive it on the shop phone
- [ ] Receive the customer email and the shop email
- [ ] Reset a password by email
- [ ] Add a product with a photo
- [ ] Print an invoice
- [ ] Open a backup in an empty database
- [ ] Hubtel only: pay a small real amount. This connection was written from Hubtel's published guide and has not been tried with a real account
