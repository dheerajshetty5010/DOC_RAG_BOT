# Architecture

## Overview

```mermaid
flowchart LR
    Client[Next.js frontend / any HTTP client] -->|POST /upload| API[FastAPI app]
    Client -->|POST /ask, /ask/stream| API
    API -->|extract text| PDF[pdfplumber]
    API -->|background task| Proc[process_document]
    Proc --> Chunker[chunker]
    Proc -->|embed chunks| OpenAI[(OpenAI API)]
    Proc -->|store chunks + vectors| DB[(Postgres + pgvector)]
    API -->|embed question / generate answer| OpenAI
    API -->|similarity search| DB
```

The browser frontend (`frontend/`, Next.js) is a separate app that only talks to
the API over HTTP. It is described in [frontend/README.md](../frontend/README.md).

## Modules

| Module | Responsibility |
|--------|----------------|
| `app/main.py` | FastAPI app and endpoints, text extraction, background processing |
| `app/models.py` | Request/response models and their validation rules |
| `app/config.py` | Loads `.env` and exposes every setting. Imported first. |
| `app/database.py` | `get_db()` connection context manager and schema setup (`init_db`) |
| `app/openai_client.py` | The single OpenAI client shared by the app |
| `app/embeddings.py` | Single and batched embedding calls |
| `app/chunker.py` | Splits text into overlapping, size-limited chunks |
| `app/rag.py` | Retrieval (`retrieve_context`), prompt building (`build_messages`), generation (`generate_answer`, streaming `stream_answer`), and `ask` |

## Upload flow

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API (/upload)
    participant B as Background task
    participant O as OpenAI
    participant D as Postgres
    C->>A: file
    A->>A: check extension, extract text (pdfplumber / UTF-8)
    A->>D: INSERT documents (status = processing)
    A-->>C: 200 {document_id, status: processing}
    A->>B: process_document(doc_id, text)
    B->>B: chunk_document(text)
    B->>O: embeddings, in batches of 100
    B->>D: INSERT chunks + UPDATE status = ready (one transaction)
    Note over B,D: On any error the transaction is rolled back<br/>and status is set to failed in a new one
```

1. **Validation and extraction** happen during the request, so the client gets a
   clear 400 for unsupported, empty, non-UTF-8 or text-less files. PDF pages are
   joined with a blank line so each page starts a new paragraph.
2. **Chunking** (`chunker.py`):
   - Text is split on blank lines into paragraphs, and empty paragraphs are dropped.
   - Paragraphs longer than `CHUNK_SIZE - CHUNK_OVERLAP` words are cut into pieces.
   - Pieces are packed into chunks of at most `CHUNK_SIZE` words (default 400).
   - Each new chunk starts with the last `CHUNK_OVERLAP` words of the previous one
     (default 50, never more than half of it), so a fact that falls on a boundary
     appears whole in at least one chunk.
3. **Embedding** (`embeddings.py`): chunks are sent to OpenAI in groups of
   `EMBEDDING_BATCH_SIZE` to stay under per-request limits.
4. **Storage**: all chunks are inserted in one bulk insert, in the same transaction
   that marks the document `ready`. A document is either fully searchable or
   `failed`, never half-stored.

Chunking and embedding happen before a database connection is opened, so slow
OpenAI calls don't hold a connection.

## Question flow

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API (/ask)
    participant O as OpenAI
    participant D as Postgres
    C->>A: question (+ chat_history)
    A->>O: embed question
    A->>D: top-k nearest chunks (cosine distance), ready docs only
    A->>A: drop chunks below similarity threshold, log all scores
    alt no chunks left
        A-->>C: "I couldn't find relevant information..."
    else
        A->>O: system prompt + recent history + context chunks + question
        O-->>A: answer
        A-->>C: {answer, sources}
    end
```

1. **Retrieval** (`rag.retrieve_context`): the question is embedded, and the
   `RETRIEVAL_TOP_K` closest chunks from `ready` documents are fetched by cosine
   distance (`<=>`). Similarity is `1 - distance`. Chunks below
   `RETRIEVAL_THRESHOLD` are dropped in Python, after every score has been logged,
   which makes the threshold easy to tune.
2. **Generation** (`rag.generate_answer`): the model receives:
   - a system prompt telling it to answer only from the provided context, say so if
     the answer isn't there, and name its sources
   - the last `CHAT_HISTORY_MESSAGES` messages of `chat_history`
   - a user message containing the retrieved chunks, each labelled with its source
     filename, followed by the question
3. **Response**: the answer plus the source filenames, without duplicates and
   most relevant first.

### Streaming (`/ask/stream`)

Retrieval is identical. The difference is generation:

1. Retrieval runs **before** the response starts, so a database or embedding
   failure is a normal HTTP 500 rather than a broken stream.
2. A `sources` event is sent immediately.
3. `rag.stream_answer` calls the chat model with `stream=True` and yields each
   piece of text, which is sent as a `token` event.
4. The stream ends with `done`, or with `error` if generation fails partway.

`rag.build_messages` builds the prompt for both `/ask` and `/ask/stream`, so the two
can't drift apart. The OpenAI stream is opened in a `with` block, so if the client
disconnects, the generator is closed and the upstream OpenAI request is closed too.
Event formats are documented in [API.md](API.md#post-askstream).

## Database schema

```sql
CREATE TABLE documents (
    id         SERIAL PRIMARY KEY,
    filename   TEXT NOT NULL,
    status     TEXT DEFAULT 'processing',   -- processing | ready | failed
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE chunks (
    id          SERIAL PRIMARY KEY,
    document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
    content     TEXT NOT NULL,
    embedding   vector(1536),               -- size from EMBEDDING_DIM
    chunk_index INTEGER                     -- position within the document
);

CREATE INDEX chunks_embedding_idx
    ON chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

Deleting a document row deletes its chunks (`ON DELETE CASCADE`).

## Design notes

- **Sync endpoints.** The endpoints are plain `def`, not `async def`, because
  psycopg2 and the OpenAI client block. FastAPI runs `def` endpoints in a thread
  pool, so one slow request doesn't stall the others.
- **One connection per unit of work.** `get_db()` opens a connection, commits on
  success, rolls back on error and always closes it. There's no pool yet (see
  [ROADMAP.md](ROADMAP.md)).
- **Background tasks run in-process.** FastAPI `BackgroundTasks` run in the same
  server process after the response. If the server stops mid-processing, that
  document stays `processing`. A job queue would fix this. See the roadmap.
- **Prompt-injection hardening.** `chat_history` only accepts `user` and
  `assistant` roles, so clients can't add their own system instructions. Content
  inside uploaded documents is still passed to the model as-is.
