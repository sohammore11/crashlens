# CrashLens — AI Production Bug & Log Detective

**CrashLens** is an industry-standard LLMOps & Backend Observability platform that ingests live application crash logs, deduplicates noisy stack traces using **TF-IDF + Cosine Similarity clustering**, correlates failures with recent **GitHub commits**, and uses an **LLM Root-Cause Detective** to explain *why* the crash happened and suggest a code fix.

---

## Architecture

```text
  [Microservice / Demo App]
             │  POST /api/v1/logs (stack trace + commit SHA)
             ▼
  [FastAPI Ingestion & ML Clustering]
     ├── Normalizes dynamic noise (UUIDs, IPs, timestamps, IDs)
     ├── TF-IDF + Cosine Similarity groups 1,000 duplicate crashes -> 1 Incident
     └── Stores events in PostgreSQL (SQLite in local zero-config dev)
             │
             ▼
  [AI Root-Cause Detective (Background Worker)]
     ├── Fetches recent commits & file diffs from GitHub REST API
     ├── Sends stack trace + diff to LLM (Groq / OpenAI / Gemini / Ollama / Heuristic)
     └── Generates plain-English root cause, suspect file:line, and code fix
             │
             ▼
  [Next.js Control Plane Dashboard] + [Discord / Slack Alerts]
```

---

## Key Engineering Highlights
- **ML Log Deduplication:** Strips volatile tokens (UUIDs, timestamps, IPs, hex addresses, numeric IDs) and clusters near-duplicate stack traces via TF-IDF n-gram cosine similarity (`scikit-learn`).
- **Multi-Provider AI Detective:** Works out-of-the-box in `mock`/heuristic mode with zero API keys, and seamlessly upgrades to **Groq**, **OpenAI**, **Google Gemini**, or **Ollama** via environment variables.
- **GitHub Commit Correlation:** Automatically pulls recent repository commits and patches to pinpoint suspect changes.
- **Production Packaging:** Dockerfiles, `docker-compose.yml` (PostgreSQL + Redis + FastAPI + Next.js + Demo App), structured JSON logging, Ruff linting, Pytest integration tests, and GitHub Actions CI.

---

## Quick Start (Docker Compose)

```bash
cp .env.example .env
docker compose up --build
```

- **Dashboard:** http://localhost:3000
- **Backend API & Swagger Docs:** http://localhost:8000/docs
- **Demo Buggy Service:** http://localhost:8001/docs

---

## Local Development (Without Docker)

### 1. Backend
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

### 3. Demo Crash Simulator (Optional)
```bash
cd demo-app
pip install -r requirements.txt
uvicorn app:app --port 8001
```

---

## Running Tests & Linting

```bash
cd backend
ruff check app tests
pytest -v
```
