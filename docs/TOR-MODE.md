# 로컬 Tor 모드

`Sherry 꾸미기`에서 켜고 끄는 1클릭 전환입니다. Sherry는 Tor를 내장하지
않고, 로컬에서 실행 중인 `tor` 데몬의 SOCKS5 프록시(`127.0.0.1:9050`)로
트래픽을 보냅니다. 구현은 `chrome/scripts/sherry-bootstrap.mjs`의
`TOR_PROXY_PREFS`와 `syncTorProxy()`에 있습니다.

## 준비

로컬에 Tor 데몬이 실행 중이어야 합니다.

```bash
brew install tor && brew services start tor   # macOS 예시
```

데몬이 꺼져 있으면 연결이 실패할 뿐, 직접 연결로 우회하지 않습니다
(fail-closed). 시작 페이지는 `sherry.tor.enabled` 토글만 바꿀 수 있고
프록시 주소는 코드에 고정돼 있어, 콘텐츠 프로세스가 임의의 프록시로
브라우저를 돌릴 수 없습니다.

## 켜면 적용되는 것

- SOCKS5 `127.0.0.1:9050`, 원격 DNS(`socks_remote_dns`,
  `socks5_remote_dns`)로 DNS도 Tor 쪽에서 해석
- `.onion` 주소 허용(`network.dns.blockDotOnion=false`)
- 직접 연결 폴백·우회 금지(`failover_direct=false`, `allow_bypass=false`),
  다른 프록시 항목 비움
- WebRTC 비활성화(`media.peerconnection.enabled=false`,
  `ice.proxy_only=true`) — UDP가 프록시를 우회하지 않도록
- QUIC/HTTP3 비활성화 — 같은 이유
- DoH 비활성화(`network.trr.mode=5`) — Tor 해석기를 우회하지 않도록
- 업데이트 확인 중단 — Tor 세션과 브라우저를 연결 짓지 않도록

이미 열려 있던 페이지는 새로고침해야 WebRTC 비활성화가 적용됩니다.

## 끄면 복원되는 것

켜기 전의 수동 프록시·WebRTC 등 관련 pref 값을
`sherry.tor.savedPrefs`에 저장해 두었다가, 끄면 그 값으로 복원합니다.
Tor를 켠 적이 없으면 기존 설정을 건드리지 않습니다
(`sherry.tor.active` 마커로 구분). Tor를 켠 채로 재시작해도 저장된
원래 값이 Tor 값으로 덮어써지지 않습니다. 모드가 켜진 동안 설정이나
`about:config`에서 관련 pref를 바꾸면 원래 Tor 값으로 되돌립니다.

## 한계

- 단순 SOCKS5 경유는 Tor Browser와 같은 수준의 익명성을 보장하지
  않습니다. 핑거프린팅 방어, 회로 격리, 플러그인·폰트 정책 등은
  Tor Browser 수준이 아닙니다.
- 프록시 주소와 포트는 고정입니다. 다른 포트에서 Tor를 돌리면
  코드(`TOR_PROXY_PREFS`)를 고쳐야 합니다.
- 데몬 자체의 설정과 보안은 Sherry가 관리하지 않습니다.
