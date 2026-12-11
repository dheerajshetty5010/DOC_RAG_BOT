# Roadmap

## Done

- **Streaming responses:** `POST /ask/stream` sends the answer as Server-Sent
  Events (`sources`, then `token`s, then `done` / `error`). See
  [API.md](API.md#post-askstream).
- **Sources in a fixed order:** most relevant first, without duplicates.
- **Chatbot frontend:** Next.js app in `frontend/` with a document panel
  (upload, live status), streamed answers, highlighted sources, Stop, Try again,
  New chat and a mobile drawer. The API allows the frontend's origin through
  `CORS_ORIGINS`. See [frontend/README.md](../frontend/README.md).

## Next up

Pick from the backlog below. Retrieval quality items (follow-up question
rewriting, richer citations) are likely to make the biggest difference to answers.

## Backlog

### Retrieval quality

- **Rewrite follow-up questions before searching.** Retrieval only looks at the
  latest question, so "what about monthly plans?" is searched without its context.
  Have the model turn it into a standalone question first.
- **Register the pgvector type** (`pgvector.psycopg2.register_vector`) so each query
  embedding is sent once in binary form, instead of three times as a text array.
- **Richer citations:** store page numbers (PDF) and chunk positions, and show
  them, for example "handbook.pdf, p. 4".
- **Switch the index to `hnsw`.** `ivfflat` builds its groupings from the rows
  present when the index is created. The app creates it on an empty table at
  first startup, which hurts search accuracy later. `hnsw` doesn't have this problem.

### Ingestion

- Token-based chunk sizes (`tiktoken`) instead of word counts.
- Join lines that a PDF breaks mid-sentence (single newlines are currently kept).
- OCR for scanned PDFs.
- More formats: `.docx`, `.html`.
- Maximum upload size.
- Move processing from in-process `BackgroundTasks` to a job queue (for example
  RQ or Celery) so a server restart doesn't leave documents stuck in `processing`.

### Reliability and operations

- Retries with backoff on OpenAI rate limits and temporary errors (`max_retries`
  on the client).
- A connection pool (`psycopg2.pool` or a switch to psycopg 3 with `psycopg_pool`).
- Automated tests (pytest) for the chunker, the endpoints and a Postgres
  integration test.
- `DELETE /documents/{id}` and re-processing of failed documents.
- Authentication and per-user document separation.
- Dockerfile and `docker-compose.yml` for the API, the frontend and the database together.
- Frontend: keep conversations across page reloads, delete documents from the panel.

## Known limitations

- Scanned (image-only) PDFs are rejected because there's no OCR.
- Conversations aren't stored on the server. The client sends the history with
  each request.
- No authentication: anyone who can reach the API can upload documents and ask
  questions.
- Documents being processed when the server stops stay in `processing`.
