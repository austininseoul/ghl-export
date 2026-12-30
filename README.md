# ghl-export

Standalone, zero-dependency, read-only CLI that exports a GoHighLevel / LeadConnector sub-account workspace to SQLite (110 relational tables), PostgreSQL 16 SQL, SHA-256 content-addressed media files, and raw JSONL.

Ships as both a zero-FFI pure-Blood `0.0.26` native binary (`~8.9 MB`, zero runtime dependencies) and a Node.js `>=22.13` implementation (`node:sqlite`).

## Install

Run directly from the repository:

```bash
node bin/ghl-export.mjs --help
```

Or link the binary globally:

```bash
npm link
ghl-export --help
```

Or run via `npx`:

```bash
npx github:austininseoul/ghl-export --help
```

## Hard Read-Only Safety Guarantee

`ghl-export` enforces read-only HTTP access in `src/exporter/httpGuard.mjs` and `src/exporter/contract.mjs` before any `fetch()` call runs:

- `GET` and `HEAD` requests are allowed.
- `PUT`, `PATCH`, and `DELETE` requests throw `ReadOnlyViolationError` before network I/O.
- `POST` requests are blocked unless the pathname matches the verified read-only search and reporting allowlist (for example, `/contacts/search/2` and `/opportunities/search`).
- A hard denylist blocks mutating paths (`/messages`, `/sms`, `/send`, `/call`, `/dial`, `/enroll`, `/trigger`, `/upsert`, `/create`, `/update`, `/delete`, `/remove`, `/publish`, `/deploy`, `/invite`, `/bulk`, `/webhook`, `/oauth/*token`) even if an allowlist pattern overlaps.
- Every request (allowed or blocked) logs to `export-audit.jsonl` with auth headers redacted (`token-id`, `authorization`, `cookie`).
- The CLI exits with code `1` if `mutatingRequests > 0` or `fkViolations > 0`.

## Quick Start

Export a location with a Private Integration Token (PIT) or OAuth Bearer token:

```bash
ghl-export \
  --location loc_your_location_id \
  --company cmp_your_company_id \
  --pit "pit-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" \
  --out ./exports/my-workspace \
  --verify
```

Export with a lifted browser session JSON file:

```bash
ghl-export \
  --session ./session.json \
  --out ./exports/my-workspace \
  --resume \
  --verify
```

## CLI Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--location <id>` | From `--session` | GoHighLevel location ID. Required unless present in `--session`. |
| `--company <id>` | From `--session` or `cmp_exported` | GoHighLevel company or agency ID. |
| `--out <dir>` | Required | Output directory. Created with mode `0700`. |
| `--base-url <url>` | `https://backend.leadconnectorhq.com` | API base URL. |
| `--session <file.json>` | None | Lifted browser session JSON file. |
| `--pit <token>` | None | Bearer PIT or OAuth access token. |
| `--api-version <ver>` | `2021-07-28` | API `Version` header value. |
| `--concurrency <n>` | `12` | Maximum concurrent read-only HTTP requests. |
| `--skip-media` | `false` | Skip downloading binary media files. |
| `--no-pg-dump` | Enabled | Skip generating `postgres/schema.sql` and `postgres/data.sql`. |
| `--resume` | `false` | Skip tasks already marked complete in `checkpoint.sqlite`. |
| `--vulture-refresh` | `false` | Enable headless Vulture JWT refresh on HTTP `401`. |
| `--verify` | `false` | Reopen `export.sqlite` and verify `0` FK violations and table counts. |
| `--quiet` | `false` | Suppress per-resource progress logs on stderr. |
| `--help`, `-h` | — | Print CLI usage and exit `0`. |

## Output Bundle Layout

`ghl-export` writes all files under `--out <dir>` (mode `0700`):

```text
<out>/
├── export.sqlite         # 110 relational tables, 5 analytical views, contacts_fts, and doc_* tables
├── checkpoint.sqlite     # Per-task resume state for --resume
├── export-audit.jsonl    # Redacted HTTP audit trail (one JSON object per request)
├── manifest.json         # Counts, timing, audit totals, FK check result, and verify summary
├── postgres/
│   ├── schema.sql        # PostgreSQL 16 DDL (110 tables, 166 indexes, 5 views, tsvector + GIN)
│   └── data.sql          # Transactional FK-ordered INSERT ... ON CONFLICT DO NOTHING dump
├── media/
│   ├── index.json        # Map of source URL to SHA-256 local path, byte length, and content type
│   └── <ab>/<sha256>.ext # Content-addressed binary assets (deduplicated by SHA-256)
└── raw/
    └── <collection>.jsonl # Exact unmodified JSON payloads per resource collection
```

## Browser for `--vulture-refresh` (optional)

Only `--vulture-refresh` needs a browser. All other exports need only Node.js.

Linux x86_64 (glibc 2.38 or later, with fontconfig and freetype installed):

```bash
curl -fsSLO https://github.com/austininseoul/ghl-export/releases/download/vulture-1.1.37/vulture-linux-x86_64.tar.gz
curl -fsSLO https://github.com/austininseoul/ghl-export/releases/download/vulture-1.1.37/SHA256SUMS
sha256sum -c SHA256SUMS
tar xzf vulture-linux-x86_64.tar.gz
export VULTURE_BIN="$PWD/vulture-1.1.37-linux-x86_64/vulture"
```

macOS and other platforms: download [moli](https://github.com/lexmount/moli/releases/tag/v1.1.37), the open-source browser that Vulture is based on, and set `VULTURE_BIN` to its path.

Then install `playwright-core` in your clone of this repository:

```bash
npm install --no-save playwright-core
```

If `playwright-core` is installed somewhere else, set `PLAYWRIGHT_CORE_PATH` to its `index.mjs`.

## PostgreSQL 16 Import

Load the exported schema and data into an empty PostgreSQL 16 database:

```bash
createdb ghl_backup
psql -d ghl_backup -v ON_ERROR_STOP=1 -f ./exports/my-workspace/postgres/schema.sql
psql -d ghl_backup -v ON_ERROR_STOP=1 -f ./exports/my-workspace/postgres/data.sql
```

Regenerate `src/sql/postgres-schema.sql` after editing any SQLite migration in `src/sql/migrations/`:

```bash
npm run export:pg-ddl
```

## Programmatic API

Import `runGhlExport` directly from the package entry point:

```js
import { runGhlExport } from "ghl-export";

const manifest = await runGhlExport({
  locationId: "loc_your_location_id",
  companyId: "cmp_your_company_id",
  pitToken: "pit-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  baseUrl: "https://backend.leadconnectorhq.com",
  outDir: "./exports/my-workspace",
  concurrency: 12,
  pgDump: true,
  skipMedia: false,
  resume: false,
  verify: true,
  quiet: false,
});

console.log(manifest.records.total, manifest.sql.fkViolations);
```

## What Exports and Boundaries

### Exported Domains

- **CRM:** location metadata, users, tags, custom fields, custom values, custom objects and records, businesses, smart lists, contacts (with detail, notes, and tasks), pipelines, stages, and opportunities.
- **Communications and Calendars:** conversations, messages (with attachments, call recordings, and transcriptions), trigger links, snippets, phone numbers, number pools, calendar groups, calendars, and calendar events.
- **Automation and Sites:** workflows (including full definitions and signed `fileUrl` JSON payloads normalized into nodes and edges), campaigns, funnels and pages, forms and submissions, surveys and submissions, blogs and posts, email templates, and domains.
- **Commerce, AI, Media, and Agency:** products and prices, invoices, estimates, schedules, templates, orders, transactions, subscriptions, coupons, social planner accounts and posts, voice AI agents, knowledge bases, conversation AI agents, media files and folders, reporting dashboards, reputation reviews, courses and memberships, snapshots, and SaaS plans.

### Boundaries

- Read-only only: `ghl-export` never creates, edits, sends, or deletes records in GoHighLevel.
- Endpoints that return HTTP `403` (missing scope or plan tier) or `404` (feature disabled) are skipped and recorded in `export-audit.jsonl` without failing the run.
- `--vulture-refresh` requires Vulture or moli, and `playwright-core`. Token-based exports (`--pit` or static `--session`) require only Node.js `>=22.13`.

## License

[MIT](LICENSE)

## Native Blood Binary

Includes a zero-FFI pure-Blood 0.0.26 native port (`package.blood`, `blood/*.blood`) built on first-party `bsqlite`, `http`, `tls`, and `std` (no Node.js runtime and no C `libsqlite3`/`libcurl` dependencies). All five SQL migrations and `postgres-schema.sql` embed directly into the single executable (`~8.9 MB`).

Build and test on Linux x86_64:

```bash
blood check
blood test
blood build --release -o ghl-export
./ghl-export --help
```

Verify behavioral parity against the Node.js reference:

```bash
node scripts/verify-parity.mjs
```

Regenerate embedded SQL constants after editing `src/sql/migrations/*.sql` or `src/sql/postgres-schema.sql`:

```bash
node scripts/gen-blood-schema.mjs
```
