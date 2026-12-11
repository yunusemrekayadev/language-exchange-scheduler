# Language Exchange Scheduler

Find a conversation partner, compare the same time in two locations, and book a session without double-booking either participant.

![English partner directory](docs/screenshots/directory-en.png)

[Booking and time-zone comparison](docs/screenshots/booking-en.png) · [Turkish mobile directory](docs/screenshots/directory-tr-mobile.png)

## Features

- Browse partners by the language they speak. Switch between Turkish and English at any point.
- Create a browser-bound profile, publish or withdraw an available time, and book a session offered by another partner.
- Preview both local times before booking. Change the display time zone or choose the device’s zone.
- Review upcoming and recent sessions, download an iCalendar event, and cancel an upcoming session to reopen the time.
- Reject repeated and skipped wall-clock times during daylight-saving transitions.

## Stack

| Technology | Reason |
| --- | --- |
| SvelteKit 3, Svelte 5, TypeScript | Server-rendered pages, typed commands, and a single responsive interface. |
| PostgreSQL 17 and node-postgres | Transactional bookings with range constraints protecting both calendars. |
| Temporal polyfill | Explicit IANA time-zone conversion with rejection of ambiguous local times. |
| Node Test Runner, Playwright, axe-core | Test time arithmetic, HTTP contracts, concurrent database writes, and browser workflows. |
| Docker Compose, GitHub Actions | Reproduce the app and its PostgreSQL schema locally and in CI. |

## Project structure

```text
src/routes/            Turkish and English pages, workspace API, command API
src/lib/               Time-zone logic, translations, styling
src/lib/server/        Sessions, PostgreSQL queries and booking transactions
database/              Versioned migration and optional fictional profiles
tests/                 Unit, HTTP integration and browser tests
.github/workflows/     GitHub Actions and environment verification
```

```mermaid
flowchart LR
    Browser["Svelte UI /tr and /en"] --> Server["SvelteKit SSR and JSON API"]
    Server --> Sessions["Browser profile session"]
    Server --> Time["Temporal wall time → UTC"]
    Time --> Ledger["Booking transaction"]
    Sessions --> Ledger
    Ledger --> Database[("PostgreSQL")]
    Browser --> Calendar["iCalendar download"]
```

## Database

```mermaid
erDiagram
    PROFILES ||--o{ AVAILABILITY : publishes
    AVAILABILITY ||--o{ BOOKINGS : lifecycle
    PROFILES ||--o{ BOOKINGS : hosts_or_books
    BOOKINGS ||--o{ PARTICIPANT_SCHEDULE : reserves
    PROFILES ||--o{ PARTICIPANT_SCHEDULE : owns
    PROFILES {
        uuid id PK
        text token_hash UK
        timestamptz session_expires_at
        text name
        text speaks
        text learns
        text zone
    }
    AVAILABILITY {
        uuid id PK
        uuid host_id FK
        timestamptz starts_at
        timestamptz ends_at
        text topic
        tstzrange during
        timestamptz withdrawn_at
    }
    BOOKINGS {
        uuid id PK
        uuid slot_id FK
        uuid host_id FK
        uuid guest_id FK
        timestamptz cancelled_at
    }
    PARTICIPANT_SCHEDULE {
        uuid booking_id PK
        uuid profile_id PK
        tstzrange during
    }
```

A booking transaction locks the offered slot, inserts the active booking, then reserves the same UTC range for the host and the guest. PostgreSQL enforces one active booking per slot and uses a GiST exclusion constraint for overlapping reservations per profile. Both reservations and the booking commit together. Cancellation removes the reservations in the same transaction and keeps the cancelled booking in recent history. The half-open `[start, end)` range allows adjacent sessions. [PostgreSQL range constraints](https://www.postgresql.org/docs/17/rangetypes.html)

## Local setup

Use Bash, Git Bash or WSL with Docker and Compose.

```bash
printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env
docker compose up --build -d --wait
docker compose run --rm migrate psql -v ON_ERROR_STOP=1 -f /schema/demo.sql
```

Open [English](http://127.0.0.1:4189/en) or [Türkçe](http://127.0.0.1:4189/tr). The optional seed provides six fictional profiles with upcoming times. PostgreSQL uses a named volume. The app binds to loopback by default.

Profiles use an opaque, HttpOnly cookie linked to a hashed token in PostgreSQL. Keep the browser cookie to manage that profile’s sessions. Set `APP_ORIGIN` to the deployed HTTPS URL and `COOKIE_SECURE=true` when running behind a TLS reverse proxy. The Docker runtime can also use a managed PostgreSQL instance through `DATABASE_URL` after applying the migration with a role permitted to provision `btree_gist`.

## Tests

Use Node.js 24 or newer. Run the HTTP and browser tests against a disposable seeded Compose instance. Use `EXCHANGE_TEST_URL` to override the default loopback address.

```bash
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:api
npm run test:e2e
npm run screenshots
```

The API suite tests competing bookings for the same slot, overlapping bookings across both roles, adjacent sessions, cancellation, and private profile data. The browser suite covers Turkish mobile rendering, keyboard and automated accessibility checks, booking, calendar export, and availability management.

## GitHub environments

GitHub Actions builds and checks `main`, `dev`, and `test`. After the checks pass, CI records the commit in the matching GitHub Environment and attaches a tested Docker image. The app runs locally through Compose. Public hosting requires a Node server and PostgreSQL.

## Design asset

The hero photo was generated with OpenAI’s built-in image tool and saved to [`static/images/conversation.webp`](static/images/conversation.webp). The self-hosted DM Sans and Instrument Serif fonts use their [SIL Open Font Licenses](static/fonts).

<details>
<summary>Image generation prompt</summary>

> Photorealistic editorial image for a refined language-exchange scheduler homepage, horizontal landscape 3:2. A naturally smiling young adult woman with dark brown hair and ochre knit sweater, in profile, having a relaxed one-on-one conversation with a young adult man in a forest-green overshirt, seated across a compact round café table, looking at one another with easy rapport. There is one notebook and two ceramic cups. Warm terracotta and apricot walls, sun from a large studio window, teal chair, subtle film grain, contemporary magazine art direction, amber highlights, soft shadows. Place both faces in the central upper-middle area with generous safe space at the top and crop-safe margins. Photograph only, no text, no letters, no logos, no watermarks, no additional people.

</details>

## Roadmap

- Add account recovery and multi-device access.
- Add opt-in reminders and meeting links.

## License

[MIT](LICENSE)
