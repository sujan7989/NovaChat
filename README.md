<div align="center">

# 👻 NovaChat

**Talk to someone in seconds — anonymous, real-time, and zero signup.**

A modern anonymous one-on-one chat platform featuring smart preference matchmaking, real-time text & image sharing, peer-to-peer WebRTC video calling, and optional Groq AI icebreakers & summaries.

[![Live Demo](https://img.shields.io/badge/Live_Demo-novachat--three.vercel.app-6e6bf5?style=for-the-badge&logo=vercel&logoColor=white)](https://novachat-three.vercel.app)
[![React](https://img.shields.io/badge/React-19-20232a?style=for-the-badge&logo=react&logoColor=61dafb)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-v4-010101?style=for-the-badge&logo=socket.io&logoColor=white)](https://socket.io)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06b6d4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-fbbf24?style=for-the-badge)](https://opensource.org/licenses/MIT)

[Live App](https://novachat-three.vercel.app) · [Features](#-features) · [Screenshots](#-screenshots) · [Architecture](#-architecture) · [Tech Stack](#-tech-stack) · [Local Setup](#-local-development)

</div>

---

## ✨ Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/landing.png" alt="NovaChat Landing Page" />
      <br />
      <sub><b>Landing Page</b> — Live online counter, aurora glassmorphism &amp; instant keyboard start</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/chat-matching.png" alt="NovaChat Smart Matchmaking Screen" />
      <br />
      <sub><b>Smart Matchmaking</b> — Live wait timer, active filter chips &amp; clean disabled states</sub>
    </td>
  </tr>
</table>

---

## 🚀 Features

| Category | Feature | Details |
|---|---|---|
| **Messaging** | Real-Time Text Chat | Low-latency Socket.IO messaging with typing indicators & accurate `clientMsgId` delivery ticks (`✓` / `✓✓`) |
| **Media** | Image Sharing & Lightbox | Share photos (up to 5 MB, gallery or camera on mobile) with full-screen lightbox preview |
| **Video** | Peer-to-Peer WebRTC Calls | Live video & audio calls with consent-based **Accept / Decline** modal, in-call chat, mute, camera toggle & fullscreen |
| **Matchmaking** | Smart Scored Matching | Ranks queued users by language overlap (`+10`), shared interests (`+3` each), vibe (`+4`) & gender preferences |
| **Matchmaking** | Instant Auto-Requeue | When a partner disconnects or skips, the freed user is automatically matched with the next waiting stranger |
| **AI** | Groq Icebreakers & Summaries | Non-blocking AI icebreaker suggestions on match & conversation summaries on exit (`llama-3.1-8b-instant`) |
| **Safety** | Moderation & Auto-Ban | Profanity filtering (`bad-words`) across both text & video chat, rate limiting, report flow & **server-side ban enforcement** |
| **UX & Design** | Glassmorphism & Motion | Dark aurora mesh UI, smooth bubble entrance animations, hover star ratings, sound alerts (shared `AudioContext`) & mobile-first layout |
| **Resilience** | Dual Store Support | Uses Upstash **Redis** with atomic queue removal in production, with automatic in-memory fallback for local dev |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    A["Client (React 19 + TS + Vite)\nVercel CDN"] <-->|"WebSocket / Polling\n(Socket.IO v4)"| B["API & Signaling Server\n(Node.js + Express)\nRender"]
    A <-->|"WebRTC P2P Media\n(STUN / TURN Relay)"| A
    B <--> C["Redis (Upstash)\nor In-Memory Fallback"]
    B --> D["Groq AI\n(llama-3.1-8b-instant)"]
    B --> E["Metered / Xirsys\nICE / TURN API"]
```

### Security & Reliability Highlights
- **Session-bound identity:** Every post-`find` Socket.IO event derives `userId` from the server-side `socketToUser` map rather than trusting client payloads.
- **Server-side ban enforcement:** Users crossing `REPORT_BAN_THRESHOLD` are disconnected immediately and blocked on `find`, `next`, `message`, and `image`.
- **CORS allowlist & Helmet:** Express and Socket.IO restrict origins via `CLIENT_URL` (no wildcard `*` in production).
- **Zero hardcoded TURN secrets:** Managed TURN credentials are loaded exclusively from environment variables (`METERED_API_KEY` or `XIRSYS_IDENT`/`XIRSYS_SECRET`).
- **Rate limiting & validation:** Per-IP HTTP rate limiting (`express-rate-limit`), per-socket message throttling, and strict payload validation on every event.
- **CI & Automated Testing:** GitHub Actions runs ESLint, Vitest integration/API suites (**33/33 passing**), and client production builds.

---

## 🛠️ Tech Stack

### Frontend
![React](https://img.shields.io/badge/React_19-20232a?style=flat-square&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript_5.9-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite_8-646cff?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_v4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
![Lucide](https://img.shields.io/badge/Lucide_Icons-18181b?style=flat-square)
![Socket.IO Client](https://img.shields.io/badge/Socket.IO_Client-010101?style=flat-square&logo=socket.io&logoColor=white)
![WebRTC](https://img.shields.io/badge/WebRTC-333333?style=flat-square&logo=webrtc&logoColor=white)

### Backend
![Node.js](https://img.shields.io/badge/Node.js_20+-339933?style=flat-square&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express_4-000000?style=flat-square&logo=express&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO_4-010101?style=flat-square&logo=socket.io&logoColor=white)
![Redis](https://img.shields.io/badge/Redis_(Upstash)-dc382d?style=flat-square&logo=redis&logoColor=white)
![Groq](https://img.shields.io/badge/Groq_AI-f55036?style=flat-square)
![Helmet](https://img.shields.io/badge/Helmet-111827?style=flat-square)

### Infrastructure & Tooling
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![Render](https://img.shields.io/badge/Render-46e3b7?style=flat-square&logo=render&logoColor=000)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088ff?style=flat-square&logo=githubactions&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-6e9f18?style=flat-square&logo=vitest&logoColor=white)
![ESLint](https://img.shields.io/badge/ESLint-4b32c3?style=flat-square&logo=eslint&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ed?style=flat-square&logo=docker&logoColor=white)

---

## 📁 Project Structure

```text
NovaChat/
├── .github/workflows/ci.yml      # CI pipeline (lint, test, client build)
├── docs/screenshots/             # README screenshots
├── render.yaml                   # Render blueprint for backend deployment
└── web/
    ├── client/                   # React 19 + TypeScript + Vite SPA (Vercel)
    │   └── src/
    │       ├── components/
    │       │   ├── Landing.tsx   # Hero, live online count, keyboard entry
    │       │   ├── Setup.tsx     # Quick match + optional Interests/Languages/Vibe
    │       │   ├── Chat.tsx      # Chat UI, lightbox, incoming call modal, ratings
    │       │   ├── VideoCall.tsx # WebRTC video overlay + in-call chat
    │       │   └── ui.tsx        # Reusable glass UI primitives
    │       ├── useWebRTC.ts      # RTCPeerConnection, ICE restart & cleanup hook
    │       ├── socket.ts         # Socket.IO client & API URL helper
    │       └── index.css         # Design tokens, aurora backdrop & keyframes
    └── server/                   # Node.js + Express + Socket.IO API (Render)
        └── src/
            ├── index.js          # Express app, CORS allowlist, ICE endpoint
            ├── socket.js         # Matchmaking, chat, WebRTC signaling, bans
            ├── matchmaking.js    # Queue & session orchestration
            ├── redis.js          # Upstash Redis store (atomic dequeue)
            ├── memstore.js       # In-memory fallback store
            ├── ai.js             # Groq icebreaker & summary generator
            ├── validation.js     # Payload validators
            ├── config.js         # Env parsing & limits
            └── __tests__/        # API & Socket integration tests (Vitest)
```

---

## 🎯 How Matchmaking Works

1. User picks their gender & preferred match (required), plus optional **Interests**, **Languages**, and **Vibes**.
2. Server scores every compatible waiting user in the queue:
   - **Language overlap:** `+10` (non-overlapping when both specify: `-5`)
   - **Shared interest:** `+3` each
   - **Vibe overlap:** `+4`
   - **Gender preference:** must be mutually compatible
3. Best-scoring pair connects **immediately** via `matched` (AI icebreaker arrives asynchronously).
4. When someone skips or disconnects, the freed partner is automatically re-queued so nobody gets stuck.

---

## 💻 Local Development

### Prerequisites
- **Node.js** `20+`
- Optional: Redis URL (Upstash/local), Groq API key, Metered/Xirsys TURN keys

### 1. Start the Backend
```bash
cd web/server
cp .env.example .env
npm ci
npm run dev
```
> Without `REDIS_URL`, the server automatically falls back to the in-memory store. Without `GROQ_API_KEY`, AI features gracefully disable.

### 2. Start the Frontend
```bash
cd web/client
npm ci
npm run dev
```
Open **`http://localhost:5173`** — the Vite dev server proxies `/api` and `/socket.io` directly to `http://localhost:4000`.

### 3. Run Lint, Tests & Build
```bash
# Backend lint & tests
npm --prefix web/server run lint
npm --prefix web/server test -- --run

# Frontend lint & production build
npm --prefix web/client run lint
npm --prefix web/client run build
```

---

## ⚙️ Environment Variables

### Server (`web/server/.env`)
| Variable | Required | Description |
|---|---|---|
| `PORT` | No | Server port (default: `4000`) |
| `NODE_ENV` | No | `development` or `production` |
| `CLIENT_URL` | **Yes (prod)** | Allowed CORS origin(s), comma-separated (e.g. `https://novachat-three.vercel.app`) |
| `REDIS_URL` | No | Upstash Redis URL (`rediss://...`). Falls back to in-memory store if omitted |
| `GROQ_API_KEY` | No | Enables AI icebreakers & chat summaries |
| `GROQ_MODEL` | No | Override Groq model (default: `llama-3.1-8b-instant`) |
| `METERED_API_KEY` | No | Fetches dynamic Metered TURN credentials |
| `METERED_APP_NAME` | No | Metered app subdomain (default: `novachat-2026`) |
| `XIRSYS_IDENT` / `XIRSYS_SECRET` | No | Fallback TURN provider credentials |
| `RENDER_EXTERNAL_URL` | No | Enables 14-minute keep-alive ping on Render free tier |

### Client (`web/client/.env.production`)
| Variable | Required | Description |
|---|---|---|
| `VITE_BACKEND_URL` | **Yes (prod)** | Deployed backend origin (e.g. `https://novachat-server-8y32.onrender.com`) |

---

## 🌐 Deployment

- **Frontend (Vercel):** Auto-deploys from `main` using `web/client` root directory (`npm run build` → `dist`).
- **Backend (Render):** Auto-deploys from `main` using [render.yaml](./render.yaml) (`web/server` root directory, health check at `/api/health`).

---

## 📄 License

Released under the [MIT License](https://opensource.org/licenses/MIT). Built by [@sujan7989](https://github.com/sujan7989).
