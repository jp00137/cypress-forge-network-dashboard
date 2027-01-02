# v0.8.0 (January 1, 2027)

New colours and tighter corners. The accent is now light purple instead of Ember orange, on neutral near-black greys. In the charts, receive is purple and transmit is orange. The sidebar emblem is white on a dark purple tile, without the glow, and no longer follows the accent colour. Panels, controls and chips have smaller corner radii. Topology links to access points are curved. The tab icon and browser theme colour match. Data, the API and the router reads are unchanged.

The topology shows WAN traffic moving on the internet line, based on the latest average. Clicking the client group shows devices by type; Inventory is linked below it.

More device names are recognised when suggesting a type, such as TV, tablet, workstation, NAS and speaker. Each device listed under a client type has a menu to set its type, saved in this browser.

For add-ons: the token names in the contract are unchanged, only their default values. An add-on that assumes the default accent is orange should be updated. The token block also holds light values under `:root[data-theme="light"]`; core never turns them on and the dashboard stays dark (docs/ADDON-DESIGN.md).

# v0.7.0 (December 19, 2026)

IPv6 visibility. A new IPv6 panel on Overview and Inventory shows the IPv6 upstream (`wan6`), the delegated prefix and its lifetime, the LAN prefixes (global and ULA), the router's WAN IPv6 address, and how many devices have IPv6. The interfaces table has separate IPv4 and IPv6 columns. Devices show their IPv6 addresses (global first, then ULA, then link-local) in the inventory, the details drawer, search and the CSV export (a new last column, so existing columns keep their positions). A change of delegated prefix is recorded as a warning event, and the Changes view compares prefixes and interface IPv6 addresses. The demo uses documentation prefixes (2001:db8::/32 and a ULA).

Interface and prefix information comes from the interface read every install already makes. Per-device IPv6 uses one new read-only request, `ip -6 neigh show`, turned on by `collect_ipv6` (set by the connect-router scripts, which now also run `verify-ipv6`). It runs as its own request: if the router gate predates it, the dashboard says to re-run the connect-router script and all other monitoring continues. A device seen only over IPv6 is listed under its link-local address. Snapshots gain `addresses6`, `ipv6_prefixes` and `ipv6_assigned` on interfaces, `ipv6` on clients and `ipv6_neighbors` (enabled, verified, error); existing fields are unchanged.

Security: a root `SECURITY.md` says how to report a problem privately, `docs/SECURITY.md` explains what the dashboard trusts and how to lock down the router (Dropbear and LuCI on the LAN only, no password logins), and Dependabot checks the Python, npm and Actions dependencies.

# v0.6.0 (December 7, 2026)

An opt-in seam for add-ons that change router settings (docs/WRITE-SEAM.md). Core still never writes to the router, and nothing changes unless you set `allow_addon_writes` to `true` in `config.local.json` (default `false`). With it on, an add-on that declares `write_routes = True` can receive POST requests under `/api/addon/<name>/write/`. Each request needs an exact local origin, a JSON body and a token that core makes at every start (`GET /api/write-token`). Every other request is still refused as before. Add-ons also get an optional `on_router(target)` hook with the router's host and username, never the key path. `/api/addons` lists `writes` for each add-on.

# v0.5.0 — December 5, 2026

A visual redesign. New type (Instrument Sans for the interface, JetBrains Mono for addresses; both bundled and OFL-licensed, so nothing loads from the internet), a refined graphite palette with a new Ember orange accent, and larger, more readable text with sentence-case labels. Green now means only "healthy" and warnings are yellow, so status never gets confused with the brand colour. The sidebar is grouped into Monitor, Router configuration, Timeline and Settings with a distinct icon per page; the header shows a status pill (demo, live, stale) instead of an avatar. The WAN tiles have sparklines, and the WAN chart has tidy axis steps, a receive area, direct line labels and a hover readout. The inventory shows icons for device types. On phones and narrow windows the sidebar becomes a slide-in menu and the topology map scales to fit. Behaviour, data, the API and the router reads are unchanged.

For add-ons: two chart tokens, `--cf-series-1` and `--cf-series-2`, join the colour contract. The RX line no longer follows `--cf-accent`, so an accent theme sets these too to recolour charts. `frontend/vite.config.js` keeps bundled fonts as files, because the CSP blocks `data:` fonts.

# v0.4.0 — November 22, 2026

Linux support (tested on Debian 13). New shell scripts mirror the PowerShell ones: `scripts/setup.sh`, `start.sh`, `test.sh` and `connect-router.sh` (the same guided, read-only router connection). The optional `install-service.sh` and `uninstall-service.sh` run the dashboard as a systemd user service. A GitHub Actions workflow runs every test on Linux, router-gate tests included. Node.js 20.19+ is now accepted (Vite 7 needs 20.19+ or 22.12+). Shell scripts are kept with LF line endings by `.gitattributes`. See docs/LINUX-SUPPORT.md.

# v0.3.3 — November 22, 2026

The page subtitle reads "CF Network Dashboard / Home network" instead of "Cypress Forge / Home network". The README shows screenshots (demo data), and new issues get a short template asking for router model, OpenWrt version and app version.

# v0.3.2 — November 22, 2026

The sidebar footer reads "CF NETWORK DASHBOARD" with the app version, now taken from `frontend/package.json` (0.3.2) instead of a hard-coded "v0.2".

# v0.3.1 — November 22, 2026

The app carries the product name: the sidebar reads "CF Network Dashboard" with the CF emblem (it follows the accent colour), the tab title is "CF Network Dashboard" with the emblem as its icon, and the demo router is "OpenWrt router". The launcher recognises both the new and the old title. The README notes that the names and the emblem are not covered by the MIT license.

# v0.3.0 — November 22, 2026 (first public release)

Core colours are now CSS custom properties (`--cf-*`) in one token block, with no visible change: every colour stays within ΔE 3.5 of before. A test keeps literal colours out of the stylesheets and components. Add-ons can set `client = "file.js"` to have the dashboard import one script from their own folder; `/api/addons` lists it as `client`. Together these let an add-on recolour the dashboard (docs/THEME-SEAM.md, docs/ADDON-DESIGN.md). The free dashboard keeps its single dark look.

# v0.2 — November 14, 2026

Added an interactive port schematic with manual associations, device profiles, tags, notes, icons, recognition and attachment labels; a persistent device ledger and event timeline; observation comparisons; saved searches; local attention thresholds; CSV exports; validated workspace backup/restore; configurable database retention; a double-click launcher; nine backend tests and eight frontend tests.

Router collection remains six fixed read commands and disabled by default. Physical port identity is not inferred from `eth0` or bridge status. Port speed/duplex, firewall rules, NAT mappings, per-device bandwidth and mesh access-point attachment remain uncollected. No router, firewall or credential settings were changed.

Database migration adds `events` and `devices` tables and an index without removing the original snapshots table. Retained v0.1 snapshots seed the device ledger. Source rollback to v0.1 ignores the extra tables; a pre-update SQLite backup is also saved in `backups/`. v0.1 source baseline is unchanged. A separate v0.2 baseline archive is provided beside the project.

Local profiles are separate browser data: names/notes, manual topology, port associations, saved filters and alert preferences are scoped by mode and browser origin. Workspace export backs up these annotations; SQLite backup backs up observations/events/inventory. Restore validates field sizes, device identifiers, thresholds, mode and topology loops. CSV fields neutralize leading spreadsheet formula characters.
