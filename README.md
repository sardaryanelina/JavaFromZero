# JavaFromZero — Java by Elina

A beginner-friendly Java teaching platform developed for **SOEN 287 — Web Programming, Fall 2026, Concordia University**.

**Team member:** Elina Sardaryan (individual project).

## Features

- Public course landing page, testimonials, registration and login.
- Student dashboard: create, view, change or cancel a class enrollment; submit, update or withdraw availability requests.
- Instructor dashboard: manage student access, the two group schedules and Zoom participant links; publish 18 lessons with shared notes/exercises and group-specific recordings.
- Manual Interac e-Transfer tracking, including partial payments and payment history.
- Private in-app notifications, announcements and dashboard-generated reminders.
- Account name and password updates; responsive layouts, filtering, sorting and pagination.

## Technology stack

HTML5, CSS, Bootstrap 5, Bootstrap Icons, browser JavaScript, Node.js (22+), Express, express-session, bcrypt, Helmet, express-rate-limit, and private JSON files. No SQL database or frontend build step is required.

## Local setup

Prerequisites: Node.js 22 or newer and npm. In the project root:

```sh
npm ci
```

Create a local `.env` file. Generate a random session secret with:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use the generated value in your private `.env` (do not commit this file):

```dotenv
SESSION_SECRET=REPLACE_WITH_YOUR_GENERATED_SECRET
PORT=3000
```

Then run:

```sh
npm start
```

Open `http://localhost:3000`. The default private `data/` directory is initialized automatically. Existing valid data is retained. Bootstrap resources are loaded from a CDN, so an internet connection is needed for the complete styling and modal experience.

### Instructor setup (once per data store)

1. Register a dedicated account using an email you control, before opening public registration to others.
2. Do not select a class or submit availability with that account.
3. Stop the server and run `node scripts/provision-instructor.js "instructor@example.com"` with your registered email.
4. Restart the server and log in through the same login page. The server routes the instructor to the instructor dashboard.

Never manually insert plaintext passwords or change account roles in the browser.

## Project structure and persistence

| Path | Responsibility |
| --- | --- |
| `public/` | Public pages, styles, images and client-side JavaScript |
| `private/` | Protected student and instructor HTML pages |
| `server.js` | Express configuration, authentication and enrollment/availability CRUD |
| `teaching-routes.js` | Protected teaching and account endpoints |
| `teaching.js` | Course, schedule, access, payment and notification rules |
| `storage.js` | Private JSON initialization, validation and atomic writes |
| `session-store.js` | Persistent server-side sessions |
| `config.js` | Environment configuration |
| `scripts/` | Manual instructor provisioning |
| `tests/` | Automated unit and integration tests |
| `deployment/` | Production configuration templates and hosting notes |

Private data consists of `users.json` (accounts, password hashes and roles), `selections.json` (mutually exclusive enrollments or availability requests), `sessions.json` (session records), and `teaching.json` (groups, sessions, lessons, payments and notifications). The app is intended for one server process writing the JSON store; concurrent server processes are not supported.

## Business rules and security

- Public registration creates students only. Instructor routes verify role on the server; student resources and payments are scoped to the authenticated account and approved group.
- Passwords are hashed using bcrypt. Session cookies are HTTP-only and secure in production; sessions are regenerated after login, and password changes invalidate earlier sessions. Origin checks, rate limiting, request-size limits and Helmet headers provide additional protections.
- Class times are interpreted in Montreal time. Active classes cannot overlap across either group. Cancellation is temporary, pending rescheduling; tuition still covers 18 lessons. Payment periods cover four lessons (two in the final period); the deadline is two calendar days before the first scheduled class in the period. No payment reminder is generated before tuition is configured.
- Payment records are entered manually after confirming Interac transfers. No banking credentials or automatic payment processing are used. Overdue payments do not automatically suspend access.
- Google Drive permissions and Zoom waiting-room access must be maintained separately. Revoking website access does not revoke previously shared external links or downloaded files. Email delivery, automatic Drive permission management, Zoom API integration, email verification and password recovery are outside the current release.

## Automated tests

From the project root, with dependencies installed:

```sh
npm test
```

To run one test file:

```sh
node --test tests/teaching.test.js
```

The tests cover configuration, JSON persistence, sessions, teaching rules and a complete HTTP workflow with synthetic accounts. The integration test starts a separate server on a temporary port and uses an isolated temporary data directory. It does not need the normal server to be stopped and does not use real student records.

## Production deployment

See `deployment/README.md` and the example configuration files. Production requires HTTPS, a private persistent data directory outside the deployed application, a strong environment-provided session secret and a verified trusted-proxy configuration. Confirm the host's Node.js version, native bcrypt support and single-process operation. Do not publish local test data, `.env` or backups. Perform live security and functionality checks before accepting real students.
