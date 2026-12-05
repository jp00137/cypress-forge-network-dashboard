# Add-on writes (core 0.6.0)

Status: **Implemented** (2026-12-05).

## Goal

Let an add-on change the router, for example to reserve an address or add a port forward, **only if the owner turns
it on**. Core itself still never writes to the router, and with the setting off (the default) the dashboard behaves
exactly as before: every request other than GET or HEAD gets 405.

Like the theme seam ([THEME-SEAM.md](THEME-SEAM.md)) and the sidebar links ([ADDON-NAV-LINKS.md](ADDON-NAV-LINKS.md)),
this is generic seam behaviour. It names no add-on and copies no add-on code. Core never talks to the router on an
add-on's behalf: the add-on uses its own SSH key, which the owner installs on the router separately.

## Behaviour

### 1. The owner's switch

`config.local.json` gains `allow_addon_writes` (default `false`). It must be exactly `true` or `false`; anything else
is a configuration error at startup.

### 2. An add-on declares writes

An add-on object sets `write_routes = True`. Once its routes are mounted, `/api/addons` lists it with
`"writes": true`. Only its paths under `/api/addon/<name>/write/` can ever receive a write.

### 3. What a write request must pass

A request that isn't GET or HEAD reaches an add-on only if **all** of these hold:

| Check | Otherwise |
|-------|-----------|
| `allow_addon_writes` is `true` | 405 "Read-only service" |
| The method is `POST` | 405 |
| The path is `/api/addon/<name>/write/<letters, digits, _ - />` of an add-on with `write_routes` (no dots, so no `..`) | 405 |
| `Origin` is present and is `http://127.0.0.1:8765` or `http://localhost:8765` | 403 "Write not allowed" |
| `Sec-Fetch-Site`, when the browser sends it, is `same-origin` | 403 |
| `Content-Type` is `application/json` (a charset is allowed) | 403 |
| `X-CF-Write-Token` equals this run's token | 403 |

The existing rules still apply first: loopback clients only, and the `Host` must be `127.0.0.1`, `localhost` or `[::1]`.

### 4. The write token

Core makes a random token (`secrets.token_urlsafe(32)`) at every start and keeps it in memory only.
`GET /api/write-token` returns `{"token": ...}` while `allow_addon_writes` is on, and 404 otherwise. Core sends no CORS
headers, so a page from another origin can't read it. An HTML form can't set the header or a JSON content type, so
a cross-site form post can't pass either.

### 5. Which router: `on_router(target)`

At startup in live mode, core calls the optional hook `on_router({"host": ..., "username": ...})` with the router
it reads from. It never passes `identity_file` or any other setting. It isn't called in demo mode. An add-on uses this
so it doesn't have to read core's files.

## What stays the same

- Core's own routes stay GET-only, whatever the setting.
- Core's collector, its read-only key and the router's read gate are unchanged.
- Add-ons without `write_routes` are unaffected: their POST routes still get 405.

## Tests

`tests/test_addons.py` `WriteSeamTests`:
- flag off: 405 and no token;
- a correct POST is accepted;
- each failed check gets 403;
- other paths and other add-ons get 405, and so do PUT, DELETE and PATCH;
- a new token on every run;
- the flag must be exactly `true`;
- `on_router` gets host and username only, and only in live mode;
- `settings()` validates the flag.
