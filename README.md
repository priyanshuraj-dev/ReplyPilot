<p align="center">
  <h1 align="center">🚀 ReplyPilot</h1>
  <p align="center">
    <strong>AI-Powered YouTube Comment Management Platform</strong>
  </p>
  <p align="center">
    Automate comment classification, reply generation, and publishing — all from one dashboard.
  </p>
  <p align="center">
    <a href="#features">Features</a> •
    <a href="#architecture">Architecture</a> •
    <a href="#tech-stack">Tech Stack</a> •
    <a href="#getting-started">Getting Started</a> •
    <a href="#api-endpoints">API Endpoints</a> •
    <a href="#security">Security</a> •
    <a href="#license">License</a>
  </p>
</p>

---

## ✨ Features

- **🔐 Google OAuth 2.0** — Secure login with YouTube channel linking
- **📥 Auto Comment Sync** — Periodically fetches new comments from all your videos every 30 minutes
- **🤖 AI Intent Classification** — Groq-hosted LLM classification (`openai/gpt-oss-20b`) detects spam, praise, criticism, questions, and neutral comments; fast structural spam gate using Shannon entropy
- **💬 Smart Reply Generation** — LLM-powered replies via Groq (`openai/gpt-oss-20b`, with optional HuggingFace fallback) and 12 customizable tone templates
- **🎭 Persona System** — Create multiple reply personas with custom bios and tones; AI-assisted persona analysis
- **📹 RAG-Powered Context** — Video transcript indexing with semantic search; asynchronous BRPOP queue consumer for non-blocking ingest
- **📊 Dashboard & Analytics** — Channel overview, video management, and comment insights
- **⚡ Background Processing** — BullMQ job queues with retry logic and exponential backoff
- **🛡️ Enterprise Security** — AES-256-GCM token encryption, CSRF protection, rate limiting, Helmet headers

---

## 🏗️ Architecture

ReplyPilot uses a **microservices architecture** with 5 independent services:

```
┌─────────────┐     ┌─────────────────┐     ┌──────────────────┐
│   React +   │────▶│   Express.js    │────▶│   BullMQ Worker  │
│   Vite UI   │     │   REST API      │     │   (Background)   │
│  (Port 5173)│     │  (Port 5000)    │     │                  │
└─────────────┘     └────────┬────────┘     └───────┬──────────┘
                             │                      │
                    ┌────────┴────────┐    ┌────────┴──────────┐
                    │    MongoDB      │    │  AI Service       │
                    │    Redis  ◀─────┼────│  FastAPI (8000)   │
                    │                 │    │                   │
                    └─────────────────┘    │  RAG Service      │
                                          │  FastAPI (8001)   │
                                          │  + BRPOP Consumer │
                                          └───────────────────┘
```

| Service | Description |
|---------|-------------|
| **Client** | React 19 + Vite frontend |
| **Server** | Express.js API with Passport.js auth, Redis sessions, cron jobs |
| **Worker** | Standalone BullMQ processor for classify, generate, post-reply, and YouTube sync jobs (+ `/health` endpoint) |
| **AI Service** | FastAPI microservice — SpamGatekeeper + language detection + Groq LLM intent classification & reply generation |
| **RAG Service** | FastAPI microservice — 9-stage transcript ingest pipeline + semantic retrieval; separate async BRPOP queue consumer |

> For a comprehensive deep-dive including data flow diagrams, RAG pipeline stages, classify pipeline architecture, and deployment setup, see [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## 🧠 How Replies Are Generated

```mermaid
flowchart LR
    A["New Comment"] --> B["SpamGatekeeper<br/>(Shannon entropy check)"]
    B -->|pass| C["Groq LLM Classifier<br/>(openai/gpt-oss-20b)"]
    C -->|generate| D["Fetch Persona"]
    D --> E["RAG Query<br/>(if transcript indexed)"]
    E --> F["Groq LLM Generation<br/>(openai/gpt-oss-20b)"]
    F --> G["Reply (pending_review)"]
    G -->|user approves & publishes| H["Post to YouTube"]
```

---

## 🛠️ Tech Stack

| Layer | Technologies |
|-------|-------------|
| **Frontend** | React 19, Vite, React Router v7, Tailwind CSS v4, Axios |
| **Backend API** | Node.js 22, Express.js 5, Passport.js, Mongoose, Winston |
| **Background Jobs** | BullMQ (Redis-backed), node-cron |
| **AI / NLP** | Python 3.11, FastAPI, OpenAI SDK (Groq API), Pydantic, langdetect |
| **LLM** | Groq (`openai/gpt-oss-20b`, configurable via `CLASSIFIER_MODEL_NAME` / `LLM_MODEL_NAME`; optional HuggingFace fallback) |
| **Embeddings** | BGE (`BAAI/bge-base-en-v1.5`, 768-dim) via sentence-transformers |
| **Vector DB** | Pinecone |
| **Primary DB** | MongoDB (Mongoose ODM) |
| **Cache / Queue** | Redis (sessions, caching, token store, BullMQ, transcript store, RAG ingest queue) |
| **Auth** | Google OAuth 2.0, express-session + connect-redis |
| **Security** | Helmet, CORS, CSRF, AES-256-GCM encryption, Rate Limiting, Shannon entropy spam detection |
| **External API** | YouTube Data API v3 |
| **Infra** | Dockerfiles for client, server, worker, ai-service, and rag |
| **Logging** | Winston (Node.js), structlog (`ai-service`), loguru (`rag`) |

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** ≥ 22 (or ≥ 18)
- **Python** ≥ 3.11
- **MongoDB** (local or Atlas)
- **Redis** (local or cloud, with `noeviction` policy recommended)
- **Google Cloud Console** project with YouTube Data API v3 and OAuth 2.0 credentials
- **Groq** API key (for intent classification and reply generation; optional `HF_TOKEN` fallback)
- **Pinecone** account (for RAG vector storage)

### 1. Clone the Repository

```bash
git clone https://github.com/ashutosh2652/ReplyPilot.git
cd ReplyPilot
```

### 2. Environment Variables

Each service has its own `.env` file. Refer to the `.env.example` / `.env.sample` in each directory.

#### `server/.env`

| Variable | Description |
|----------|-------------|
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth 2.0 client secret |
| `GOOGLE_REDIRECT_URI` | OAuth callback URL |
| `MONGODB_URI` | MongoDB connection string |
| `REDIS_URL` | Redis connection string |
| `SESSION_SECRET` | Express session secret (use a long random string) |
| `CLIENT_URL` | Frontend URL (e.g., `http://localhost:5173`) |
| `AI_SERVICE_URL` | AI service URL (e.g., `http://localhost:8000`) |
| `YOUTUBE_API_KEY` | YouTube Data API key (optional for authenticated flows) |
| `TOKEN_ENCRYPTION_KEY` | 32+ char key for AES-256-GCM token encryption |
| `REDIS_BULL_PREFIX` | BullMQ Redis key prefix (e.g., `replypilot`) |

#### `worker/.env`

| Variable | Description |
|----------|-------------|
| `MONGODB_URI` | Shared MongoDB connection |
| `REDIS_URL` | Shared Redis host or connection string |
| `REDIS_BULL_PREFIX` | Must match `server/.env` |
| `TOKEN_ENCRYPTION_KEY` | Must match `server/.env` |
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth 2.0 client secret |
| `GOOGLE_REDIRECT_URI` | OAuth callback URL |
| `SESSION_SECRET` | Shared session secret |
| `AI_SERVICE_URL` | AI service base URL |
| `RAG_SERVICE_URL` | RAG service base URL |

#### `ai-service/.env`

| Variable | Description |
|----------|-------------|
| `GROQ_API_KEY` | Groq API key (used for classification & generation) |
| `CLASSIFIER_MODEL_NAME` | Groq model for classification (default `openai/gpt-oss-20b`) |
| `LLM_MODEL_NAME` | Groq model for reply generation |
| `RAG_SERVICE_URL` | RAG service base URL |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_USERNAME` / `REDIS_PASSWORD` / `REDIS_USE_TLS` | Redis connection for spam gatekeeper |
| `HF_TOKEN` | Optional HuggingFace API token fallback for generation |

#### `rag/.env`

| Variable | Description |
|----------|-------------|
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_USERNAME` / `REDIS_PASSWORD` / `REDIS_USE_TLS` | Redis connection settings |
| `PINECONE_API_KEY` | Pinecone API key |
| `PINECONE_INDEX_NAME` | Pinecone index name (default `yt-rag`) |

### 3. Install & Run Each Service

#### Client (React Frontend)

```bash
cd client
npm install
npm run dev          # → http://localhost:5173
```

#### Server (Express API)

```bash
cd server
npm install
npm run dev          # → http://localhost:5000
```

#### Worker (BullMQ)

```bash
cd worker
npm install
npm run dev
```

#### AI Service (FastAPI)

```bash
cd ai-service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000 --reload
```

#### RAG Service (FastAPI + Separate Queue Consumer)

```bash
cd rag
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8001 --reload
```

In a separate terminal (with the same venv activated), start the transcript ingestion consumer:

```bash
cd rag
python -m app.worker.queue_consumer
```

---

## 📁 Project Structure

```
ReplyPilot/
├── client/                     # React + Vite Frontend
│   ├── src/
│   │   ├── api/                # Axios API modules (channel, comments, replies, personas)
│   │   ├── components/         # Shared UI (ProtectedRoute, VideoCard, CommentCard)
│   │   ├── context/            # AuthContext provider
│   │   ├── hooks/              # Custom hooks (useAuth)
│   │   ├── layouts/            # AppLayout wrapper
│   │   └── pages/              # 6 page components
│   └── vite.config.js
│
├── server/                     # Express.js Backend API
│   ├── server.js               # Entry point + graceful shutdown
│   └── src/
│       ├── config/             # env, db, redis, passport, cors
│       ├── controllers/        # Route controllers
│       ├── middleware/          # Auth, CSRF, rate limiter, YouTube token, logging, error
│       ├── models/             # Mongoose schemas (User, Channel, Video, Comment, Reply, Persona)
│       ├── routes/             # API route definitions
│       ├── services/           # Business logic (Channel, Queue, Reply, AI)
│       ├── mapper/             # Data transformation layers
│       ├── jobs/               # Cron jobs (syncComments)
│       └── utils/              # Crypto, logger, YouTube helpers
│
├── worker/                     # BullMQ Background Worker
│   ├── main.js                 # Entry point + /health server + shutdown handlers
│   ├── Dockerfile              # Production worker container
│   ├── config/                 # DB, Redis, env config
│   ├── models/                 # Shared Mongoose models
│   ├── tasks/                  # classify, generate, postReply, youtubeSync, scheduler
│   └── utils/                  # HTTP client, logger, YouTube helpers
│
├── ai-service/                 # Python AI Microservice
│   ├── app/
│   │   ├── api/v1/             # Endpoints: classify, classify_batch, generate, generate_batch
│   │   ├── services/           # classify_service (SpamGatekeeper → langdetect → Groq), generate, rag_client
│   │   ├── core/               # Pydantic Settings, structlog logger
│   │   ├── prompts/            # 12 tone templates + non_english_guard.txt
│   │   ├── schemas/            # Pydantic request/response models
│   │   └── main.py             # FastAPI app factory + /health
│   ├── Dockerfile              # Lightweight production container (no local PyTorch)
│   └── requirements.txt        # Python dependencies
│
├── rag/                        # Python RAG Microservice
│   ├── app/
│   │   ├── api/                # Routes (ingest, query, health + health/ready)
│   │   ├── pipeline/           # 9-stage ingest: IndexGuard → reader → cleaner → chunker → context → BGEEmbedder → payload → PineconeVectorStore → mark
│   │   ├── retrieval/          # query_embedder, searcher, reranker
│   │   ├── services/           # IngestOrchestrator, query service
│   │   ├── worker/             # QueueConsumer (Redis BRPOP, stall recovery, exponential backoff)
│   │   ├── core/               # loguru logger, Pydantic settings, exception hierarchy
│   │   └── main.py             # FastAPI app factory + lifespan
│   ├── Dockerfile
│   ├── requirements.txt
│   └── scripts/                # benchmark_embedding.py, seed_redis.py
│
├── infra/
│   └── docker/                 # Dockerfiles for client & server
│
├── ARCHITECTURE.md             # Detailed system architecture documentation
└── README.md                   # ← You are here
```

---

## 🔄 How It Works

1. **User logs in** via Google OAuth → YouTube channel is linked
2. **Comments sync** automatically every 30 minutes via cron job
3. **Classification worker** picks up new comments → `SpamGatekeeper` (Shannon entropy fast check) → `langdetect` → Groq LLM (`openai/gpt-oss-20b`) classifies English comments (spam / praise / criticism / question / neutral)
4. **Generation worker** drafts AI-powered replies using the user's selected persona + optional RAG context from indexed video transcript
5. **User reviews** replies on the dashboard → approves, edits, or rejects
6. **Post-reply worker** publishes approved replies directly to YouTube (with idempotency safeguards)
7. **RAG ingest** happens asynchronously via the BRPOP queue consumer — no blocking HTTP calls needed

---

## 📡 API Endpoints

### Server (Express.js — Port 5000)

| Route | Method | Description |
|-------|--------|-------------|
| `/api/auth/google` | GET | Initiate Google OAuth login |
| `/api/auth/google/callback` | GET | OAuth callback handler |
| `/api/auth/logout` | POST | Logout and destroy session |
| `/api/channel` | GET | Fetch/sync channel info from YouTube |
| `/api/channel/videos` | GET | List synced videos |
| `/api/channel/videos/:videoId/comments` | GET | Fetch comments for a video |
| `/api/channel/videos/:videoId/comments/sync` | POST | Sync comments for a video |
| `/api/comments` | GET | List/filter all comments |
| `/api/comments/:id/intent` | PATCH | Manually update comment intent |
| `/api/personas` | GET/POST | List / create reply personas |
| `/api/personas/:id` | GET/PUT/DELETE | CRUD on a single persona |
| `/api/batch` | POST | Bulk enqueue comments for classify → generate |
| `/api/batch/:jobId` | GET | Check batch job status |
| `/api/replies` | GET | List generated replies |
| `/api/replies/:replyId/approve` | PUT | Approve a reply |
| `/api/replies/:replyId/publish` | PUT | Queue an approved reply for YouTube publishing |
| `/api/replies/:id` | DELETE | Delete a reply |
| `/health` | GET | Service liveness probe |

### AI Service (FastAPI — Port 8000)

| Route | Method | Description |
|-------|--------|-------------|
| `/api/v1/classify` | POST | Classify single comment intent |
| `/api/v1/classify_batch` | POST | Batch classify comments |
| `/api/v1/generate` | POST | Generate a single reply |
| `/api/v1/generate_batch` | POST | Batch generate replies |
| `/health` | GET | Service & Groq readiness check |

### RAG Service (FastAPI — Port 8001)

| Route | Method | Description |
|-------|--------|-------------|
| `/api/v1/ingest` | POST | Enqueue transcript for async ingestion |
| `/api/v1/query` | POST | Semantic search over indexed transcripts |
| `/health` | GET | Liveness probe (always 200) |
| `/health/ready` | GET | Readiness probe (checks Redis + Pinecone) |

---

## 🔒 Security

- **AES-256-GCM** encryption for Google refresh tokens at rest
- **Redis-backed sessions** with 7-day TTL and session regeneration on login
- **CSRF protection** on all state-changing endpoints
- **Rate limiting** with Redis store to prevent API abuse
- **Helmet** HTTP security headers
- **CORS** whitelist configuration
- **User data caching** (15-min TTL) to minimize database exposure
- **Shannon entropy spam detection** — fast-path structural check that rejects keyboard-smash and random-string comments before the ML model runs

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](./LICENSE) file for details.

---

<p align="center">
  Built with ❤️ by <strong>Priyanshu</strong>
</p>
