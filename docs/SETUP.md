# Setup and Running

## Prerequisites

- **Python 3.10+**
- **PostgreSQL with the pgvector extension.** Docker is the easiest way to get both.
- **An OpenAI API key** with access to the embeddings and chat models
  (see [CONFIGURATION.md](CONFIGURATION.md)).

## 1. Start Postgres with pgvector

### Option A: Docker (recommended)

The `pgvector/pgvector` image is plain Postgres with pgvector already installed:

```powershell
docker run -d --name docqa-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=docqa -p 5432:5432 pgvector/pgvector:pg16
```

This matches the default `DATABASE_URL` in `.env.example`:
`postgresql://postgres:postgres@localhost:5432/docqa`.

Later, stop and start it with `docker stop docqa-db` / `docker start docqa-db`.
Data is kept in the container until you remove it (`docker rm docqa-db`).

### Option B: Supabase (hosted, free tier)

1. Create a project at supabase.com, then enable the `vector` extension under
   **Database → Extensions**.
2. Click **Connect** and copy the **Session pooler** connection string. The direct
   connection is IPv6-only on the free plan, which many networks don't support.
3. In `.env`, set `DATABASE_URL` to that string with your database password filled
   in (remove the `[ ]` around the placeholder) and `?sslmode=require` on the end:

   ```ini
   DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```

If the password contains `@`, `:`, `/` or `#`, URL-encode it or pick one without
them. The app enables row-level security on its tables, so Supabase's public
Data API can't read them.

### Option C: An existing Postgres install

Install pgvector for your Postgres version (see the
[pgvector install guide](https://github.com/pgvector/pgvector#installation)), then
create the database:

```sql
CREATE DATABASE docqa;
```

The app runs `CREATE EXTENSION IF NOT EXISTS vector` on startup. That needs the
pgvector files installed on the server, and a database user allowed to create
extensions (a superuser, or the database owner on Postgres 13+).

## 2. Install Python dependencies

**Windows (PowerShell)**

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

If activation is blocked by the execution policy, run this once and try again:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

**macOS / Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## 3. Configure

Copy the template and fill in your OpenAI key:

```powershell
Copy-Item .env.example .env      # macOS/Linux: cp .env.example .env
```

```ini
OPENAI_API_KEY=sk-...
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/docqa
```

`.env` is loaded automatically on startup and is excluded from git by `.gitignore`.
Values already set in the environment take priority over `.env`, so this also works:

```bash
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/docqa"
export OPENAI_API_KEY="sk-..."
```

All other settings are optional; see [CONFIGURATION.md](CONFIGURATION.md).

## 4. Run the server

```powershell
uvicorn app.main:app --reload
```

Run this from the project root (the folder containing `app/`). On startup the app
creates the pgvector extension, the `documents` and `chunks` tables, and the vector
index if they don't exist yet.

- API: <http://localhost:8000>
- Interactive docs (Swagger UI): <http://localhost:8000/docs>

`--reload` restarts the server when code changes; leave it off in production.
Settings are read once at startup, so restart after editing `.env`.

## 5. Try it

```powershell
# Upload the sample document
curl.exe -X POST "http://localhost:8000/upload" -F "file=@samples/handbook.md"

# Wait until its status is "ready"
curl.exe "http://localhost:8000/documents"
```

Then ask a question. See [API.md](API.md) for all endpoints and more examples.

> **Windows note:** in Windows PowerShell, `curl` is an alias for
> `Invoke-WebRequest`, which takes different arguments. Type `curl.exe` to use real
> curl, or use the `Invoke-RestMethod` examples in [API.md](API.md).

## 6. Run the chat frontend

The web interface is a Next.js app in `frontend/`. It needs **Node.js 20+**. Keep
the backend running and, in a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>, add `samples/handbook.md` in the Documents panel, and
once it shows Ready, ask "What is the refund policy?".

The frontend calls the API at `http://localhost:8000` by default. To change that,
copy `frontend/.env.example` to `frontend/.env.local` and set `NEXT_PUBLIC_API_URL`.
If you serve the frontend from an address other than `http://localhost:3000`, add
that address to `CORS_ORIGINS` in the backend's `.env` (see
[CONFIGURATION.md](CONFIGURATION.md#frontend-access-cors)). More detail is in
[frontend/README.md](../frontend/README.md).

## Troubleshooting

| Symptom | Likely cause / fix |
|---------|--------------------|
| `OpenAIError: The api_key client option must be set` at startup | `OPENAI_API_KEY` is missing. Check `.env` exists in the project root and has the key. |
| `connection refused` / `could not connect to server` | Postgres isn't running or `DATABASE_URL` is wrong. Check `docker ps`. |
| `could not open extension control file ... vector.control` | pgvector isn't installed on that Postgres server. Use the Docker image or install pgvector. |
| `permission denied to create extension "vector"` | The database user can't create extensions. Run `CREATE EXTENSION vector;` once as a superuser. |
| Document stays `failed` | Check the server log: the full error is logged as `Failed to process <filename>`. Often an invalid OpenAI key or exceeded quota. |
| Upload returns 400 "No text could be extracted" | The PDF is a scan (images only). OCR isn't supported yet. |
| Every question gets "I couldn't find relevant information" | No documents are `ready` yet, or the similarity cutoff is too strict. See "Tuning retrieval" in [CONFIGURATION.md](CONFIGURATION.md). |
| Frontend says "Can't reach the API at http://localhost:8000" | The backend isn't running, `NEXT_PUBLIC_API_URL` points elsewhere, or the frontend's address isn't in `CORS_ORIGINS` (the browser console shows a CORS error in that case). |
| `ModuleNotFoundError: No module named 'app'` | Run `uvicorn` from the project root, not from inside `app/`. |
