# OnCall Memory

**An Incident Response AI Agent for Engineering & SRE Teams that gets measurably smarter after every production outage — powered by Hindsight, Groq, and Band AI Desktop.**

Built for **HackwithHyderabad 4.0: AI Agents That Learn Using Hindsight**.

---

## The Problem

Production incidents repeat across on-call rotations. When a `SEV-1` HikariCP connection pool exhaustion or Kafka consumer rebalance storm hits at 2:00 AM:
- On-call engineers waste **30–60 minutes** re-diagnosing issues another teammate already solved weeks ago.
- Generic AI chatbots give textbook guesses without knowing **your service quirks** (e.g., `promo-engine` bypassing `PgBouncer:6432`, or Envoy SDS requiring a rollout restart to pick up `cert-manager` rotations).
- Worse, engineers repeat **runbook steps that previously failed** (like blindly restarting pods during pool exhaustion or scaling Kafka partitions mid-incident).

**Business Impact:** Every repeated minute of downtime degrades customer SLAs and spikes Mean-Time-To-Resolution (**MTTR**).

---

## Architecture

```mermaid
flowchart LR
    SRE["On-Call SRE<br/>(React + Vite Dark Console)"] -->|1. Paste Alert / Run Demo Mode| API["Express API Server<br/>(Node.js + TypeScript)"]
    API -->|2. Pre-Recall & Tool Calls| HS["Hindsight Memory Engine<br/>(Cloud or Self-Hosted Docker)"]
    API <-->|3. Function-Calling Triage<br/>gpt-oss-120b / qwen3-32b| GROQ["Groq Inference API"]
    GROQ -->|recall_past_incidents /<br/>get_service_runbook| HS
    API -->|4. Resolve & Retain<br/>Root Cause + Outcome + MTTR| HS
    API -->|5. Synthesize Living Runbooks| HS
    API -->|6. Escalate War Room Brief| BAND["Band AI Desktop<br/>(War Room + @repo-fixer)"]
```

---

## How Hindsight Memory Is Used (`retain`, `recall`, `reflect`)

OnCall Memory uses the official **`@vectorize-io/hindsight-client`** SDK connected to an isolated SRE memory bank (`oncall-memory-prod`):

1. **`recall` (Before Every Diagnosis)**
   - Triggered automatically before triage AND interactively by the Groq LLM via the `recall_past_incidents` and `get_service_runbook` function calls.
   - Queries Hindsight across `world`, `experience`, and `observation` memory types (`budget: 'mid'`, `includeEntities: true`).
   - Surfacing is 100% transparent in the **"Memory Used (Hindsight Recall)"** right-hand panel: shows each recalled memory, its fact type, past MTTR, outcome (`worked` / `failed`), `timesHelped` counter, and **why it matched**.

2. **`retain` (After Every Resolved Incident)**
   - When an engineer resolves an incident in the Incident Console, `client.retain(...)` stores a structured narrative containing: service, severity, category, customer impact, error signature, verified root cause, fix command, **failed steps to avoid**, outcome, and actual MTTR.
   - Tagged with `service:<name>`, `severity:<sev>`, `category:<cat>`, and `outcome:<worked|failed>` for filtered retrieval and Memory Timeline inspection.
   - Increments the `timesHelped` counter on every recalled memory that contributed to a successful fix.

3. **`reflect` (Team Knowledge & Living Runbooks)**
   - The **Team Knowledge** view calls `client.reflect(bankId, ..., { responseSchema, includeFacts: true, includeToolCalls: true })`.
   - Synthesizes:
     - **Top Recurring Failure Patterns** across microservices
     - **Riskiest Services** ranked by incident count and average MTTR
     - **Highest-Success Fixes** with real success percentages
     - **Auto-Generated Living Runbooks** per failure type — including explicit **"Steps Known to Fail (Avoid)"**

---

## Key Features

- **Incident Console + Memory Used Panel**: Paste any alert/stack trace (or pick a realistic sample) to get root cause, confidence score, estimated MTTR, CLI remediation commands with historical success rates, and live Hindsight recall citations.
- **Memory ON vs Memory OFF Side-by-Side**: Runs the exact same alert twice in parallel — cold-start LLM vs Hindsight-augmented agent — highlighting exact MTTR saved, confidence gained, and failed steps avoided.
- **Learning Curve Dashboard**: Dual charts tracking MTTR drop (`~52m -> ~5m`) and accuracy climb (`~46% -> ~96%`) from Incident #1 to #25+, plus engineering hours saved.
- **60-Second Judge Demo Mode**: One-click guided story progressing from **Incident #1 (Generic Cold Start)** -> **Incident #5 (Personalized Org Memory)** -> **Incident #15+ (Expert-Level Triage)**.
- **Memory Timeline & Reuse Counter**: Filterable log of every retained memory with Hindsight Cloud sync status and `timesHelped` tracking.
- **Resilient Edge-Case Handling**: Gracefully handles empty memory, duplicate incident detection (`409` with override option), huge logs (`>8,000` chars truncated cleanly), malformed logs, and automatic Groq model fallback (`openai/gpt-oss-120b` -> `qwen/qwen3-32b` -> deterministic fallback).

---

## Band AI Desktop Integration

**Band AI Desktop** ([https://www.band.ai](https://www.band.ai)) is a multi-agent desktop control plane that connects local coding agents (Claude Code, Cursor, Codex, Copilot) and human engineers inside shared War Rooms using `@mention` routing and `band-mcp`.

### How OnCall Memory Integrates with Band AI Desktop
1. **War Room Escalation Bridge (`POST /api/band/dispatch`)**:
   - From the Incident Console (or automatically upon incident resolution), engineers can click **"Escalate to Band Desktop War Room"**.
   - OnCall Memory dispatches a structured `[SEV-1]` brief containing the Hindsight-recalled root cause, proven fix command, and an `@repo-fixer` mention to Band's Agent API (`POST https://app.band.ai/api/v1/agent/chats/{room_id}/events`).
2. **Ready-to-Copy `band-mcp` Configuration**:
   - Under **Memory Timeline & Band AI**, OnCall Memory generates a copy-paste `band-mcp` config snippet so your Band Desktop room and local IDE agents stay synced.
3. **Preview Mode Fallback**:
   - When `BAND_API_KEY` and `BAND_ROOM_ID` are not yet set in `.env`, dispatches run in `band-preview` mode so you can inspect the exact War Room payload live during demos.

### Manual Band Desktop Setup (If Using Live Band Room)
1. Sign in to **Band Desktop** (`https://www.band.ai`) and open/create an SRE room (e.g., `#prod-oncall-war-room`).
2. Copy your Room ID and generate an Agent API Key (`band_a_...`).
3. Add `BAND_API_KEY` and `BAND_ROOM_ID` to `.env` and restart `npm run dev`.

---

## Setup & Running Locally

### 1. Prerequisites
- **Node.js 20+** (`npm` 10+)
- **Hindsight Cloud** key (`HINDSIGHT_API_KEY`) **OR** Docker for self-hosted Hindsight
- **Groq API** key (`GROQ_API_KEY`)

### 2. Configure `.env`
Copy `.env.example` to `.env` and add your keys:
```bash
cp .env.example .env
```
- **For Hindsight Cloud:**
  ```env
  HINDSIGHT_URL=https://api.hindsight.vectorize.io
  HINDSIGHT_API_KEY=your_hindsight_cloud_key
  ```
- **For Self-Hosted Hindsight via Docker:**
  ```bash
  docker compose up -d
  ```
  And set in `.env`:
  ```env
  HINDSIGHT_URL=http://localhost:8888
  ```

### 3. One-Command Install & Run
```bash
npm run setup
npm run seed   # Loads 25 realistic production incidents into Hindsight + reflects initial runbooks
npm run dev    # Starts Express backend (:4010) + Vite React UI (:5173)
```

Open **http://localhost:5173** in your browser.

### 4. Run Automated Tests
```bash
npm test
```

---

## Screenshots

- **Incident Console & Memory Used Panel**: Shows alert input, AI diagnosis with proven CLI commands, failed-step warnings, and live Hindsight recall citations.
- **Memory ON vs Memory OFF**: Side-by-side comparison proving exact MTTR and confidence improvements.
- **Learning Curve**: Dual SVG charts tracking MTTR reduction and root-cause accuracy across Incidents #1–#25+.
- **Team Knowledge (Hindsight Reflect)**: Auto-generated living runbooks, recurring patterns, and riskiest services.

*(Capture live screenshots from `http://localhost:5173` after seeding for your Devpost/submission deck.)*

---

## 2-Minute Live Demo Script

1. **0:00 – 0:20 (Hook & Problem)**:
   - Open **http://localhost:5173**. Point to the green **Hindsight Cloud** status badge (`25 memories` loaded).
   - Explain: *"On-call engineers spend 45+ minutes re-solving outages their team already fixed last month. OnCall Memory gives SRE agents persistent memory using Hindsight."*
2. **0:20 – 0:55 (60-Second Demo Mode / Memory ON vs OFF)**:
   - Click **"Demo Mode (60s)"** (or select *DB Pool Exhaustion (`checkout-api`)* and click **"Compare: Memory ON vs OFF"**).
   - Show **Memory OFF** giving generic guesses (`~46m MTTR`), while **Memory ON** immediately recalls Incident #1 & #9 from Hindsight, cites **PgBouncer port 6432**, warns **not to blindly restart pods**, and drops MTTR to **~6m**.
   - Point to the **"Memory Used (Hindsight Recall)"** sidebar showing *Why matched* + Agent Tool Execution Trace.
3. **0:55 – 1:25 (Learning Curve & Team Knowledge)**:
   - Switch to **Learning Curve**: highlight MTTR dropping from **~47m -> ~5m** and accuracy climbing from **~53% -> ~95%**.
   - Switch to **Team Knowledge**: show Hindsight `reflect()` auto-generated runbooks with **"Steps Known to Fail (Avoid)"**.
4. **1:25 – 2:00 (Live Retain + Band Desktop Escalation)**:
   - Back on **Incident Console**, click **"Escalate to Band Desktop War Room"** and submit **Resolve & Retain Memory** with actual MTTR `5` min.
   - Open **Memory Timeline & Band AI** to show the newly retained incident synced to Hindsight Cloud, `timesHelped` incremented, and the `@repo-fixer` War Room escalation ready for Band Desktop.
