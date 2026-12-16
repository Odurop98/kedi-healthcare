# API

Base address: `https://YOUR-API/api`. Requests and answers are JSON. Money is in Ghana Cedis, such as `181` or `45.5`. The database stores whole pesewas.

**Errors** look like this. `fields` is there when a form needs fixing.
```json
{ "error": { "code": "validation_failed", "message": "Please check the highlighted details.", "fields": { "customer.phone": "Please enter a valid phone number, for example 024 123 4567." } } }
```
Common status codes: 400 wrong input, 401 sign in, 403 not allowed, 404 not found, 409 conflict (such as `out_of_stock`), 429 too many tries, 503 an outside service is down.

**Signing in.** Customers and administrators get a token and send `Authorization: Bearer TOKEN`. Customer tokens last 30 days, administrator tokens 10 hours. Guests open their own order with the header `X-Order-Token`.

## Shop

| Method and address | What it does |
|---|---|
| `GET /health` | Is the API up |
| `GET /store` | Contact details, categories, delivery options, payment methods, regions |
| `GET /products` | Filters: `q`, `category`, `min`, `max`, `featured`, `available`, `sort` (`popular`, `newest`, `price_asc`, `price_desc`, `name`), `limit`, `page` |
| `GET /products/:slug` | One product and its approved reviews |
| `POST /products/:slug/reviews` | Customer who bought it: `rating`, `body` |
| `GET /categories`, `GET /reviews` | Lists for the website |
| `POST /cart/quote` | Works out totals. Saves nothing |
| `POST /orders` | Places an order |
| `GET /orders/:reference` | One order, for its owner |
| `POST /orders/:reference/pay` | Opens the payment page again |
| `POST /orders/track` | `reference` and `phone`. Returns no name or address |
| `POST /payments/:reference/verify` | Asks the payment company for the result |
| `POST /contact`, `POST /newsletter`, `POST /newsletter/unsubscribe` | Forms |

### Place an order
```json
POST /orders
{
  "idempotencyKey": "a-random-text-of-16-or-more-characters",
  "items": [{ "id": "KEDI012", "quantity": 2 }],
  "discountCode": "",
  "paymentMethod": "paystack",
  "customer": { "fullName": "Ama Mensah", "phone": "0241234567", "whatsapp": "", "email": "ama@example.com" },
  "delivery": { "zoneId": 2, "address": "House 5, Ring Road", "region": "Greater Accra", "city": "Accra", "instructions": "" }
}
```
`paymentMethod`: `paystack`, `hubtel`, `whatsapp`, `momo`, `bank_transfer` or `cod`. Only methods listed by `/store` are accepted. Prices in the request are ignored. Sending the same `idempotencyKey` again returns the same order.

The answer has `reference`, `accessToken`, `total`, `whatsappUrl`, and `checkoutUrl` for online payment. If the payment company is down, it has `paymentError` instead. The order is saved and can be paid later.

## Customer account: `/account`

| Method and address | What it does |
|---|---|
| `POST /register`, `/login`, `/logout` | Account |
| `POST /forgot-password`, `/reset-password`, `/change-password` | Password |
| `POST /verify-email`, `/resend-verification` | Email. Guest orders join the account after this |
| `GET /me`, `PUT /me` | Details |
| `GET /orders` | Order history |
| `GET /wishlist`, `POST /wishlist` (`ids`), `DELETE /wishlist/:id` | Favourites |

## Webhooks

`POST /webhooks/paystack` needs a valid `x-paystack-signature` (HMAC SHA-512 of the raw body). It handles `charge.success`, `charge.failed` and `refund.processed`. Each event is stored in `payment_webhooks` and handled once. If handling fails, the API answers 500 and Paystack sends it again.

`POST /webhooks/hubtel` only starts a status check, because Hubtel does not sign its messages.

## Dashboard: `/admin`

Every address needs an administrator token and the permission shown. An owner has them all.

| Address | Methods | Permission |
|---|---|---|
| `/auth/login`, `/auth/forgot-password`, `/auth/reset-password` | POST | none |
| `/auth/me`, `/auth/logout`, `/auth/change-password` | GET, POST, POST | signed in |
| `/overview` | GET | `dashboard.read` |
| `/alerts`, `/alerts/read` | GET, POST | signed in |
| `/products`, `/products/:id` | GET, POST, PUT, PATCH, DELETE | `products.read`, `products.write` |
| `/products/:id/images`, `/products/:id/images/:imageId` | POST (form field `images`), PUT, DELETE | `products.write` |
| `/categories`, `/categories/:id` | GET, POST, PUT, DELETE | `products.read`, `products.write` |
| `/inventory`, `/inventory/movements` | GET | `inventory.read` |
| `/inventory/:id/adjust`, `/inventory/:id/threshold` | POST, PUT | `inventory.write` |
| `/orders`, `/orders/:id`, `/orders.csv` | GET | `orders.read` |
| `/orders/:id/fulfilment`, `/delivery-fee`, `/cancel`, `/notes` | POST (notes: PUT) | `orders.write` |
| `/orders/:id/record-payment`, `/refunded` | POST | `payments.write` |
| `/payments`, `/payments/:reference/verify` | GET, POST | `payments.read` |
| `/customers`, `/customers/:id`, `/subscribers.csv` | GET | `customers.read` |
| `/messages`, `/messages/:id` | GET, PATCH | `customers.read` |
| `/discounts`, `/discounts/:id` | GET, POST, PUT, DELETE | `promotions.read`, `promotions.write` |
| `/reports/sales`, `/products`, `/payments`, `/inventory` | GET with `from`, `to`, `unit`, `format=csv` | `reports.read` |
| `/reviews`, `/reviews/:id` | GET, PATCH | `content.read`, `content.write` |
| `/settings`, `/settings/:key` | GET, PUT | `content.*` or `settings.*` |
| `/delivery-zones`, `/delivery-zones/:id` | GET, POST, PUT, DELETE | `settings.read`, `settings.write` |
| `/team`, `/team/:id` | GET, POST, PATCH | `team.manage` |
