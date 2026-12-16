# OnCall Memory

**An Incident Response AI Agent for Engineering & SRE Teams that learns from every production outage — powered by Hindsight, Groq, and Band AI Desktop (Preview).**

Built for **HackwithHyderabad 4.0: AI Agents That Learn Using Hindsight**.

- **Live Demo:** https://oncall-memory.vercel.app
- **Repository:** https://github.com/Anurag-tiwaricodes/oncall-memory

---

## The Problem

Production incidents repeat across on-call rotations. When a `SEV-1` HikariCP connection pool exhaustion or Kafka consumer rebalance storm hits at 2:00 AM:
- On-call engineers waste **30–60 minutes** re-diagnosing issues another teammate already solved weeks ago.
- Generic AI chatbots give textbook guesses without knowing **your service quirks** (e.g., `promo-engine` bypassing `PgBouncer:6432`, or Envoy SDS requiring a rollout restart to pick up `cert-manager` rotations).
- Worse, engineers repeat **runbook steps that previously failed** (like blindly restarting pods during pool exhaustion or scaling Kafka partitions mid-incident).

---

## Architecture

```mermaid
flowchart LR
    SRE["On-Call SRE<br/>(React + Vite Console)"] -->|1. Paste Alert / Compare| API["Express API Server<br/>(Rate-Limited & Auth Guarded)"]
    API -->|2. Pre-Recall & Tool Calls| HS["Hindsight Memory Engine<br/>(Cloud or Self-Hosted Docker)"]
    API <-->|3. Function-Calling Triage<br/>gpt-oss-120b / fallback| GROQ["Groq Inference API"]
    GROQ -->|recall_past_incidents /<br/>get_service_runbook| HS
    API -->|4. Resolve & Retain<br/>Root Cause + Outcome + MTTR| HS
    API -->|5. listMemories + reflect| HS
    API -->|6. Preview War Room Dispatch| BAND["Band AI Desktop<br/>(Preview Integration)"]
```

---

## How Hindsight Memory Is Used (`retain`, `recall`, `reflect`, `listMemories`)

OnCall Memory uses the pinned **`@vectorize-io/hindsight-client` (`1.3.2`)** SDK connected to an isolated SRE memory bank (`oncall-memory-prod`):

1. **`recall` (Before Every Diagnosis)**
   - Triggered automatically before triage AND interactively by the Groq LLM via the `recall_past_incidents` and `get_service_runbook` function calls.
   - Queries Hindsight across `world`, `experience`, and `observation` memory types (`budget: 'mid'`, `includeEntities: true`).
   - Surfaced transparently in the **"Recalled Context"** panel with match reasons and reuse counts.

2. **`retain` (After Every Resolved Incident)**
   - Stores verified root cause, fix command, failed steps to avoid, outcome (`worked`/`partial`/`failed`), and actual MTTR.
   - Tagged with `service:<name>`, `severity:<sev>`, `category:<cat>`, and `outcome:<worked|failed>`.
   - Real user feedback (`"Was the diagnosis correct?"`) is recorded in `ResolveForm` to track live measured diagnosis accuracy.

3. **`reflect` (Team Knowledge & Living Runbooks)**
   - The **Knowledge** view calls `client.reflect(bankId, ..., { responseSchema, includeFacts: true, includeToolCalls: true })` to synthesize recurring failure patterns, high-risk services, proven fixes, and auto-generated runbooks (including explicit **Avoid** steps).

4. **`listMemories` (Persistent Memory Timeline)**
   - `GET /api/memories` reads directly from `client.listMemories(bankId, { limit: 250 })` and merges with local metadata so the Memory Timeline survives Vercel serverless cold starts.

---

## Honest Metrics & Scoring Formulas

We do **not** steer LLM confidence or MTTR predictions via forced prompt ranges:

- **Memory OFF (`useMemory = false`):** The LLM receives no organizational memory and no numeric range constraints — its own unconstrained `confidenceScore` and `estimatedMttrMinutes` are returned directly.
- **Memory ON (`useMemory = true`):**
  - **Estimated MTTR (`estimatedMttrMinutes`):** Computed server-side as the **median** of historical `mttrMinutes` across recalled memories for the same `service` (falling back to the same `category`, and falling back to the model's own estimate if no matching memory has a recorded MTTR).
  - **Confidence Score (`confidenceScore`):** When `memoriesUsed.length === 0`, uses the model's unconstrained estimate. When `memoriesUsed.length > 0`, derived deterministically from memory count ($N$) and mean Hindsight relevance score ($\bar{s}$, defaulting to `0.65` when omitted):
    $$\text{confidenceScore} = \operatorname{clamp}_{[30, 99]}\left(\operatorname{round}\left(35 + \min\left(1, \frac{N}{5}\right)\cdot 30 + \bar{s}\cdot 34\right)\right)$$

---

## Measured Evaluation (`npm run eval`)

Run a chronological, zero-leakage evaluation against a separate isolated Hindsight bank (`oncall-memory-eval`):

```bash
npm run eval
```

For each incident $k = 1 \dots 25$ in chronological order:
1. Analyzes incident $k$ with **Memory OFF** and **Memory ON** (the eval bank contains **only** incidents $1 \dots k-1$).
2. Scores both diagnoses (`0` or `1`) against ground-truth `rootCause` and `fixApplied` using one strict-JSON LLM-judge call.
3. Retains incident $k$ into `oncall-memory-eval`.
4. Writes full per-incident results and rolling accuracy to `server/data/eval.json`, rendered under **"Measured results"** on the **Learning Curve** page (distinct from the **"Illustrative synthetic history"** section).

---

## Production Safety & Vercel Reliability

- **Admin Endpoint Protection:** `POST /api/seed` and `POST /api/reset` require the `x-admin-token` header matching `ADMIN_TOKEN`. On Vercel (`VERCEL=1`), if `ADMIN_TOKEN` is unset, both routes return `403 Forbidden`.
- **Rate Limiting:** `POST /api/incidents/analyze` and `POST /api/incidents/compare` are rate-limited via `express-rate-limit` to **20 requests/minute per IP** (with `trust proxy` enabled for Vercel).
- **Serverless Timeouts & Fallbacks:** Groq per-call timeout is `12s`, trying at most **2 models** (`openai/gpt-oss-120b` -> fallback) before deterministic fallback. `compare` runs Memory OFF and Memory ON in parallel. `vercel.json` sets `maxDuration: 60` (Hobby plan maximum).
- **Vercel Cold-Start Persistence Note:** On Vercel, the Memory Timeline (`GET /api/memories`) reads live from Hindsight Cloud (`listMemories`), and retained incidents persist in Hindsight Cloud (`oncall-memory-prod`). However, Vercel's serverless filesystem is ephemeral (`/tmp`), so local analytics curve rows and preview Band dispatches reset to the bundled `server/data/store.json` snapshot when a serverless container cold-starts.

---

## Band AI Desktop Integration (Preview)

> **Status:** **Preview Integration** (unverified against a live Band workspace without user credentials).

**Band AI Desktop** ([https://www.band.ai](https://www.band.ai)) connects local coding agents inside shared rooms via `band-mcp` and the Band Agent API (`https://app.band.ai`):
- **Dispatch Endpoint:** `POST ${BAND_BASE_URL}/api/v1/agent/chats/{chat_id}/messages` with header `X-API-Key: ${BAND_API_KEY}` (`server/src/services/band.ts`).
- **`band-mcp` Snippet:** Generates a copy-paste MCP configuration (`uvx band-mcp` with `BAND_API_KEY` and `BAND_BASE_URL`).
- **Preview Fallback:** When `BAND_API_KEY` and `BAND_ROOM_ID` are unset, dispatches run in `band-preview` simulation mode.

---

## Setup & Running Locally

### 1. Prerequisites
- **Node.js 20+** (`npm` 10+)
- **Hindsight Cloud** key (`HINDSIGHT_API_KEY`) **OR** Docker for self-hosted Hindsight
- **Groq API** key (`GROQ_API_KEY`)

### 2. Configure `.env`
```bash
cp .env.example .env
```
Fill in `HINDSIGHT_URL=https://api.hindsight.vectorize.io` (or `http://localhost:8888` with `docker compose up -d`), `HINDSIGHT_API_KEY`, `GROQ_API_KEY`, and optionally `ADMIN_TOKEN` / Band AI keys.

### 3. Install, Seed, Evaluate & Run
```bash
npm run setup
npm run seed   # Seeds 25 incidents into Hindsight Cloud
npm run eval   # Runs chronological Memory OFF vs ON benchmark -> server/data/eval.json
npm run dev    # Starts Express (:4010) + Vite React UI (:5173)
```

### 4. Run Automated Tests
```bash
npm test
```

---

## Screenshots

Place captured screenshots in `docs/screenshots/`:
- `docs/screenshots/console.png` — Incident Console & Recalled Context panel
- `docs/screenshots/compare.png` — Memory ON vs Memory OFF comparison
- `docs/screenshots/learning-curve.png` — Measured eval results & synthetic MTTR history
- `docs/screenshots/knowledge.png` — Hindsight Reflect living runbooks

---

## 2-Minute Live Demo Script

1. **0:00 – 0:20 (Problem & Live App):** Open https://oncall-memory.vercel.app. Show `Hindsight Cloud` status and explain repeated 2 AM outages.
2. **0:20 – 0:55 (Memory ON vs OFF):** Select *DB Pool Exhaustion (`checkout-api`)* and click **Compare Memory ON vs OFF**. Contrast generic Memory OFF against Memory ON recalling PgBouncer port `6432` and avoiding failed pod restarts.
3. **0:55 – 1:30 (Measured Results & Team Knowledge):** Open **Learning Curve** to show **Measured results** from `npm run eval` (chronological LLM-judge accuracy lift) alongside **Illustrative synthetic history**, then open **Knowledge** (`Hindsight reflect()` runbooks).
4. **1:30 – 2:00 (Resolve & Retain + Band Preview):** Submit **Resolve & Retain in Hindsight** with *"Was the diagnosis correct?"* checked, and view **Memory Timeline** (`listMemories`) + **Band AI Desktop (Preview)**.
