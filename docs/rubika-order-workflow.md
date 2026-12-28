# Rubika order review workflow

This backend sends order notifications to a Rubika bot and stores all decisions in PostgreSQL. The bot is an operations interface; the database remains the source of truth.

## What happens

1. The customer submits an order from the frontend.
2. The backend creates the order, payment and `ORDER_CREATED` outbox record in one Prisma transaction.
3. The Rubika worker reads the outbox and sends the order summary, inline action buttons and uploaded receipt (when present).
4. The manager can approve the payment, reject it, or send a customer-facing note.
5. The backend persists payment/order status and the manager note.
6. The customer's Orders and Payments pages refresh every 20 seconds and show the decision and note.

If Rubika is unavailable, the order is still created. The outbox retries delivery with exponential backoff and marks an event FAILED after eight attempts.

## Local setup (Windows PowerShell)

Run commands from:

`D:\Projects\Templates\mobiletemplate-backend`

1. Copy `.env.example` to `.env`.
2. Preserve your existing `DATABASE_URL` and `JWT_SECRET` values. Set `FRONTEND_URL=http://localhost:5173`.
3. Create a Rubika bot and set `RUBIKA_BOT_TOKEN` in `.env`. Do not put this token in frontend/dashboard environment files or commit it.
4. In Rubika, open the bot, press Start and send `/start`.
5. Run:

```powershell
npm install
npx prisma migrate dev
npx prisma generate
npm run rubika:identify-admin
```

6. The ID helper prints the private `chatId` and manager `userId` from pending Rubika updates. Copy those values into `RUBIKA_ADMIN_CHAT_ID` and `RUBIKA_ADMIN_USER_ID` in the backend `.env`.
7. Start the backend:

```powershell
npm run dev
```

The worker validates the bot token with `getMe`, then starts polling updates and processing the notification outbox. Keep a single backend process running for this bot token while using polling.

## Manager actions

- **Approve payment**: permitted only when the payment has a receipt; sets payment to PAID and order to CONFIRMED.
- **Reject payment**: sets payment to FAILED and order to CANCELLED.
- **Send note**: prompts the manager for text and stores it in `Payment.adminNote`; the customer sees it in Orders and Payments.

Only the configured manager `userId` in the configured private chat is allowed to use bot actions.

## API authorization

- Customers can read only their own orders and payments.
- Admins can read all orders and payments.
- Order status changes, payment status changes and dashboard APIs require the admin role.
- The backend computes order totals from current product prices; it does not trust a total sent by the browser.

## Important runtime notes

- The receipt file is uploaded to the backend's `uploads/receipts` directory. The Rubika worker uploads the local file to Rubika via `requestSendFile` and then sends the returned `file_id`.
- `.rubika/updates-offset.json` stores the polling cursor and is ignored by Git.
- If the manager IDs are not configured, the API starts normally and the Rubika worker stays disabled. Pending outbox records remain in the database until the worker is enabled.
- Polling requires outbound HTTPS access from the backend to Rubika. It does not require a public webhook URL.
- The outbox provides retryable, at-least-once delivery; in rare cases where Rubika accepts a message but the backend crashes before marking the outbox event SENT, the manager may receive a duplicate notification.
