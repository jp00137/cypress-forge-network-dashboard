# Security model

What CF Network Dashboard protects against, what it trusts, and what you should do on your side. To report a problem,
see [SECURITY.md](../SECURITY.md).

## What it defends against

| Threat | Defence |
|--------|---------|
| Other machines on your network or the internet | Serves only on `127.0.0.1` and refuses any client that isn't local. |
| A malicious website you visit (cross-site requests, DNS rebinding) | Accepts only the `127.0.0.1` / `localhost` host names and its own origin. The API is GET-only, and a strict Content-Security-Policy blocks injected scripts. |
| A stolen or misused dashboard key | On the router, the key can only run a gate script. The gate runs the dashboard's exact read commands and refuses everything else (no shell, no port forwarding, no agent forwarding). `python -m backend.cli verify-locked` proves it. |
| A swapped router (man in the middle) | SSH host keys are checked strictly. A changed key stops collection until you confirm it. |
| Secrets leaking into the UI or history | SSH errors are reduced to fixed summaries. Raw error text and key paths only reach the local console. |
| Changes to your router | The dashboard never writes. Add-on writes stay off unless you set `allow_addon_writes` (see below). |

## What it trusts

The dashboard trusts **your computer and your user account**. Anything that runs as you can do what you can:

- **The dashboard SSH key** (`cypress_forge_collector`) has no passphrase, so the dashboard can run unattended.
  Anything running as you can read it, but the router gate limits that key to the dashboard's reads.
- **History** (`data/history.sqlite3`), **backups** (`backups/`) and **exports** are a list of your devices, their
  addresses and your firewall settings. Keep them private: don't sync them to shared folders or attach them to
  public issues.
- **Add-on writes.** With `allow_addon_writes` on, any program on your computer can fetch the per-run write token
  from `http://127.0.0.1:8765/api/write-token` and send changes the add-on allows. That is no more than such a
  program could already do with the add-on's own write key, which also sits in your user folder. Only turn writes on
  if you trust everything that runs on this computer. Websites still can't do it: the token is only served to the
  dashboard's own origin.
- **Add-ons** run inside the dashboard with its permissions. Install only add-ons you trust.

## Lock down your router

The dashboard can't secure your router for you, and its installer deliberately changes nothing but its own key.
These are the steps that matter most on OpenWrt:

1. **Keep management off the internet.** SSH (Dropbear) and the web interface (LuCI) should only listen on the LAN.
   On a default OpenWrt install the `wan` zone rejects input, so check you haven't added a port forward or traffic
   rule that opens port 22, 80 or 443 from `wan`. In LuCI: *Network → Firewall → Port Forwards / Traffic Rules*.
2. **Bind Dropbear to the LAN.** *System → Administration → SSH Access*: set **Interface** to `lan`. From a shell:
   `uci set dropbear.@dropbear[0].Interface='lan'; uci commit dropbear; service dropbear restart`.
3. **Turn off SSH password login** once your keys work (the dashboard key, and your own admin key in
   `/etc/dropbear/authorized_keys`). Same page: uncheck **Password authentication** and **Allow root logins with
   password**. From a shell:
   `uci set dropbear.@dropbear[0].PasswordAuth='off'; uci set dropbear.@dropbear[0].RootPasswordAuth='off'; uci commit dropbear; service dropbear restart`.
   Keep an SSH session open while you test a fresh login, so you can't lock yourself out.
4. **Use a strong root password.** LuCI still uses it.
5. **Keep OpenWrt updated.** Firmware security fixes matter more than anything on the PC side.

To revoke the dashboard's access, run `python -m backend.cli router-remover --pubkey <key>.pub --out remove.sh` and
run that script on the router. It removes only the dashboard's key.

## Project guardrails

Rules for anyone changing this code:

1. No WAN-facing dashboard, port forwards, or public endpoints by default.
2. Servers listen on loopback only. LAN or mobile access would need authentication, authorization, a TLS strategy
   and a firewall review first.
3. Collectors use fixed read-only commands with minimum privileges. Every new router read goes through the generated
   gate (`backend/router_access.py`) and its tests. Never embed passwords or private keys in code.
4. Never commit device inventories, MAC addresses, private IPs from real deployments, tokens, backup configs, or logs
   with secrets. Demo data uses documentation ranges only (192.0.2.0/24, 2001:db8::/32).
5. Rate-limit polling. No scanning or probing.
6. Distinguish observed data from manual assumptions. Track collection timestamps and provenance.
7. Core never modifies the router. An add-on may, only when the owner sets `allow_addon_writes` (off by default),
   only through POST routes under `/api/addon/<name>/write/` with an exact origin, a JSON body and a per-run token
   (docs/WRITE-SEAM.md), and only with its own SSH key that the owner installs on the router.
8. Dependencies are pinned. Dependabot proposes updates. Review the changelog of a security update before merging it.
