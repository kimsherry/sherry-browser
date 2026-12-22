# Sherry Browser — Tor Mode

## Stage 1 (Active now): local Tor daemon over SOCKS5

**Customize Sherry → Tor Proxy** routes the whole browser, every window and tab, through a Tor daemon that is already running on this computer. Sherry does not ship or start Tor.

```bash
brew install tor && brew services start tor   # macOS, listens on 127.0.0.1:9050
```

Tor Browser's own daemon listens on port `9150`, so it does not work with this toggle. Check the connection at <https://check.torproject.org>.

The toggle sets `sherry.tor.enabled`. `chrome/scripts/sherry-bootstrap.mjs` watches it and sets the prefs below, which the Start Page itself has no permission to touch.

| Preference | On | Off (Firefox default) |
| :--- | :--- | :--- |
| `media.peerconnection.enabled` | `false` | `true` |
| `media.peerconnection.ice.proxy_only` | `true` | `false` |
| `network.proxy.type` | `1` (manual) | `5` (system) |
| `network.proxy.socks` | `"127.0.0.1"` | `""` |
| `network.proxy.socks_port` | `9050` | `0` |
| `network.proxy.socks_version` | `5` | `5` |
| `network.proxy.socks_remote_dns` | `true` | `false` (SOCKS4 only) |
| `network.proxy.socks5_remote_dns` | `true` | `true` (the one SOCKS5 uses) |
| `network.dns.blockDotOnion` | `false` | `true` |
| `network.proxy.failover_direct` | `false` | `true` |
| `network.proxy.allow_bypass` | `false` | `true` |
| `network.proxy.http`, `network.proxy.ssl` | `""` | `""` |
| `network.proxy.no_proxies_on` | `""` | `""` |

- If Tor is not running, pages fail to load. Neither pages nor browser system requests (updates of blocklists and similar) fall back to a direct connection.
- **WebRTC is disabled**, so video and voice calls in web pages do not work. To make a call, turn the mode off and reload the page.
- Reload pages that were open before the mode was turned on. They keep the WebRTC API until then: new connections are limited to the proxy, but a call already in progress is not cut off.
- The mode survives a restart and is applied again at startup.
- Turning it off resets these prefs, so a manual proxy (SOCKS, HTTP or HTTPS) or "No proxy for" list set earlier in Settings has to be entered again. A changed WebRTC pref goes back to its default too.
- Changing any of these prefs while the mode is on, in Settings or `about:config`, is undone immediately. Turn the mode off first to use another proxy.

### What it does not protect

This hides the IP address from ordinary page loads. It is **not** equivalent to Tor Browser:

- **Local addresses** (`localhost`, `127.0.0.1`) always connect directly.
- **Extensions** with the proxy permission can still route requests elsewhere.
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
