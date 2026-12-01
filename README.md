# WRAP PANIC! 우당탕탕 선물 포장 대작전

컨베이어 벨트 위로 흘러오는 물건을 친구들과 릴레이로 포장하는 모바일 3D 파티 게임입니다.
로그인 없이 닉네임과 방 코드만으로 참가합니다.

**플레이:** https://sodam-wd.github.io/wrap-panic/

## 모드

| 모드 | 인원 | 내용 |
|---|---|---|
| 싱글 | 1명 | 혼자 컨베이어 도전. 서버 없이 브라우저에서 실행 |
| 협동 | 2–4명 | 한 팀이 작업대를 나눠 릴레이 포장 |
| 대결 | 1:1 ~ 4:4 | 방장이 순차(한 팀씩, 상대 관람) 또는 동시(같은 물건, 심판 1명 이상) 선택 |
| 자유 포장 | 1명 | 원하는 물건을 시간 제한 없이 포장 |

- 컨베이어가 멈춘 동안 모든 작업대가 동시에 작업하고, 시간이 끝나면 2초 동안 다음 작업대로 이동합니다.
- 첫 작업대는 새 물건을 받고, 중간 작업대는 앞 사람의 포장을 이어서 고치며, 마지막 작업대가 출고합니다. 다음 물건은 미리 볼 수 없습니다.
- 도구: 포장지(전체/부분, 16색 × 8무늬), 가위, 테이프 4종, 리본 4종, 스티커 12종, 펜(4굵기, 글자). 회전/확대, 내 작업 되돌리기.
- 점수: 12개 자동 기준 중 비밀 3개(각 100점). 동시 대결은 심판이 협동성·완성도·예술성을 0–100으로 채점해 합산(최대 600). 결과는 위에서부터 3초마다 공개되며 동점은 공동 우승입니다.
- 결과 화면에서 갤러리(초기/중간/최종)와 공유 이미지(개인 선물/전체 선물/팀 결과 × 1080×1080/1080×1920 PNG)를 제공합니다.

준비 화면은 세로, 게임 시작부터 결과·공유까지는 가로 화면입니다. 모든 참가자가 가로로 돌려야 시작합니다.

## 지원 환경

- 최신 모바일 Chrome(Android), Safari(iOS), 데스크톱 Chrome/Edge/Firefox/Safari
- WebGL 필수. 미지원 기기에서는 안내가 표시됩니다.
- 진동은 지원 기기에서만 동작합니다. 그래픽 품질은 자동/낮음/중간/높음에서 고를 수 있습니다.

## 데이터

- 계정, 결과, 포장 기록을 영구 저장하지 않습니다.
- 브라우저에는 설정(소리, 진동, 볼륨, 그래픽)만 저장되고, 재접속용 토큰은 탭을 닫으면 사라지는 sessionStorage에 보관됩니다.
- 멀티플레이 방 상태는 진행 중에만 서버(Cloudflare Durable Object)에 임시로 보관되며, 방이 끝나거나 비면 삭제됩니다(최대 24시간).

## 구조

```
src/        React + React Three Fiber 클라이언트 (ui, scene, game, net, export, audio)
shared/     클라이언트와 서버가 함께 쓰는 타입, 프로토콜, 게임 엔진, 점수 계산
server/     Cloudflare Workers + Durable Objects(SQLite) + WebSocket 서버
assets/     게임 이미지 (PNG)
```

싱글과 자유 모드는 같은 게임 엔진을 브라우저에서 실행하고, 협동과 대결은 서버가 시간, 컨베이어, 투표, 점수, 재접속을 처리합니다. 서버는 역할별로 걸러낸 정보만 보내므로 다음 물건, 비밀 기준, 다른 작업대, 자동 점수가 미리 전달되지 않습니다.

## 실행

Node.js 24 이상(npm 11)이 필요합니다.

```bash
npm ci
cp .env.example .env          # VITE_SERVER_URL=http://localhost:8787
npm run dev:server            # 로컬 서버 (wrangler dev, http://localhost:8787)
npm run dev                   # 클라이언트 (http://localhost:5173)
```

검사와 빌드:

```bash
npm run typecheck
npm run build
```

## 배포

- **프론트엔드:** `main`에 push하면 GitHub Actions(`.github/workflows/deploy-pages.yml`)가 빌드해 GitHub Pages에 게시합니다. 서버 주소는 저장소 변수 `VITE_SERVER_URL`로 주입합니다.
- **백엔드:** `npx wrangler login` 후 `npm run deploy:server`. 허용 출처는 `server/wrangler.toml`의 `ALLOWED_ORIGINS`에서 설정합니다.

## 라이선스와 출처

- 코드: 모든 권리는 저작자에게 있습니다.
- 이미지: `assets/`의 PNG는 이 게임 전용 에셋이며 다른 용도로 사용할 수 없습니다.
- 글꼴: Pretendard(SIL OFL), Lilita One·Barlow Condensed(SIL OFL, Google Fonts), Gmarket Sans(G마켓 무료 글꼴). 외부 CDN에서 불러옵니다.
- 소리: Web Audio API로 실시간 합성하며 외부 음원 파일을 사용하지 않습니다.
