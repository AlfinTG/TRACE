# Security

## What is protected

- Passwords are hashed before they are stored. Plain passwords are never stored or logged.
- Sign-in uses an opaque random session token stored as a hash. A token stops working when the account signs out and after it expires.
- The browser session cookie is marked secure when `TRACE_COOKIE_SECURE=true`.
- CORS allows only the origins listed in `TRACE_CORS_ORIGINS`. No wildcard.
- Error responses give a plain message. Stack traces stay on the server.
- Login attempts are limited per account to slow down password guessing.
- Admin routes check the admin role on the server for every request.

## What is not protected yet

- No online payment, so no card data is ever received.
- One server process, one database. No automatic failover. Take database backups before the third paying hospital.
- Rate limits live in the database. They work on one node and need a shared store if we add a second.
- No outbound email. Invites and reset links are not sent by the app.
- Sample prices are not real hospital rates. Do not present them as quotes.

## Reporting a problem

Email Alfin Tom George at alfintomgeorge10747@gmail.com with the page, the time and the steps. Do not open a public issue for a live security problem.
