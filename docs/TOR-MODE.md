# Sherry Browser — Tor Mode

## Stage 1 (Active now): local Tor daemon over SOCKS5

**Customize Sherry → Tor Proxy** routes the whole browser, every window and tab, through a Tor daemon that is already running on this computer. Sherry does not ship or start Tor.

```bash
brew install tor && brew services start tor   # macOS, listens on 127.0.0.1:9050
```

Tor Browser's own daemon listens on port `9150`, so it does not work with this toggle. Check the connection at <https://check.torproject.org>.

The toggle sets `sherry.tor.enabled`. `chrome/scripts/sherry-bootstrap.mjs` watches it and sets the proxy prefs, which the Start Page itself has no permission to touch.

| Preference | On | Off (Firefox default) |
| :--- | :--- | :--- |
| `network.proxy.type` | `1` (manual) | `5` (system) |
| `network.proxy.socks` | `"127.0.0.1"` | `""` |
| `network.proxy.socks_port` | `9050` | `0` |
| `network.proxy.socks_version` | `5` | `5` |
| `network.proxy.socks_remote_dns` | `true` | `false` (SOCKS4 only) |
| `network.proxy.socks5_remote_dns` | `true` | `true` (the one SOCKS5 uses) |
| `network.dns.blockDotOnion` | `false` | `true` |

- If Tor is not running, pages fail to load. They do not fall back to a direct connection.
- The mode survives a restart and is applied again at startup.
- Turning it off resets these prefs, so a manual SOCKS proxy set earlier in Settings has to be entered again.
- Changing the proxy in Settings while the mode is on overrides it until the next start; the toggle still shows on.

### What it does not protect

This hides the IP address from ordinary page loads. It is **not** equivalent to Tor Browser:

- **WebRTC** can send UDP outside the proxy and reveal the real IP address.
- **Browser system requests** (updates of blocklists and similar) may connect directly when the proxy fails (`network.proxy.failover_direct`).
- **Other proxy settings**: only the SOCKS fields are set. An HTTP or HTTPS proxy already entered in Settings takes precedence over SOCKS, and "No proxy for" sites stay direct.
- **Fingerprinting**: Sherry does not look like Tor Browser, so it stands out among Tor users.
- **Cookies and logins** are shared with normal browsing, and sites do not get separate Tor circuits.

Use Tor Browser when anonymity matters.

## Stage 2 (Planned): Private Window with Tor

A bundled Tor daemon, used only by a separate private window.

- Sherry starts and stops its own `tor` process on a random local port, and shows the bootstrap progress.
- Only that window uses the proxy, through a per-request proxy filter (`nsIProtocolProxyService.registerChannelFilter`) instead of the global prefs. Normal windows stay direct.
- One circuit per site, through SOCKS username/password isolation.
- WebRTC off, `privacy.resistFingerprinting` on and nothing written to disk in that window. The first two are global prefs today, so they need engine work.
- Requests fail closed when Tor is down.
- Packaging needs signed `tor` binaries for each platform and a way to ship Tor security updates quickly.
