# Configuration

All settings live in [`app/config.py`](../app/config.py) and can be overridden in
`.env` or as environment variables (environment variables win). Settings are read
once at startup: **restart the server after changing them.**

## Required

| Variable | Example | Purpose |
|----------|---------|---------|
| `OPENAI_API_KEY` | `sk-...` | OpenAI key used for embeddings and answers |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/docqa` | Postgres connection string |

## Models

| Variable | Default | Purpose |
|----------|---------|---------|
| `EMBEDDING_MODEL` | `text-embedding-3-small` | Model used to embed chunks and questions |
| `EMBEDDING_DIM` | `1536` | Vector size. **Must match the embedding model.** |
| `EMBEDDING_BATCH_SIZE` | `100` | Chunks per embeddings request |
| `CHAT_MODEL` | `gpt-4o-mini` | Model that writes the answers |
| `CHAT_TEMPERATURE` | `0.3` | Lower is more focused and repeatable |
| `CHAT_MAX_TOKENS` | `500` | Maximum answer length |
| `CHAT_HISTORY_MESSAGES` | `4` | How many recent history messages are sent to the model |

### Changing the embedding model

`EMBEDDING_DIM` sets the size of the `chunks.embedding` column, and vectors from
different models can't be compared. To switch models (for example to
`text-embedding-3-large`, 3072 dimensions):

1. Set `EMBEDDING_MODEL` and `EMBEDDING_DIM` in `.env`.
2. Drop the old data: `DROP TABLE chunks; DELETE FROM documents;`. The table is
   only created if it doesn't exist, so it must be dropped for the new size to apply.
3. Restart the server and re-upload your documents.

Note that pgvector's `ivfflat` and `hnsw` indexes support at most 2000 dimensions
for the `vector` type, so 3072-dimension embeddings would also need an index change.

## Retrieval

| Variable | Default | Purpose |
|----------|---------|---------|
| `RETRIEVAL_TOP_K` | `5` | Maximum chunks given to the model per question |
| `RETRIEVAL_THRESHOLD` | `0.3` | Minimum cosine similarity (0–1) for a chunk to be used |

### Tuning retrieval

Every question logs the similarity scores of its top-k chunks, including the ones
that were rejected:

```text
INFO app.rag: Retrieval for 'What is the refund policy?': scores=[0.612, 0.548, 0.41, 0.29, 0.22] threshold=0.3
```

- **Answers say "couldn't find relevant information" when the documents do cover
  it:** the best scores are below the threshold. Lower `RETRIEVAL_THRESHOLD`.
- **Answers pull in unrelated material:** raise the threshold, or lower
  `RETRIEVAL_TOP_K`.
- With `text-embedding-3-small`, clearly relevant chunks usually score around
  0.3–0.6. Scores well above 0.7 are rare, which is why the old 0.7 default
  rejected most good matches.

## Chunking

| Variable | Default | Purpose |
|----------|---------|---------|
| `CHUNK_SIZE` | `400` | Maximum words per chunk |
| `CHUNK_OVERLAP` | `50` | Words carried over from the previous chunk. Must be smaller than `CHUNK_SIZE`. |

Smaller chunks give more precise matches but less context per chunk. Larger chunks
give more context but weaker matches. Changing these only affects documents
uploaded afterwards.

## Frontend access (CORS)

| Variable | Default | Purpose |
|----------|---------|---------|
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated list of browser origins allowed to call the API, for example `http://localhost:3000,https://docqa.example.com` |

Browsers block a page on one origin (the Next.js frontend on port 3000) from
reading responses from another (the API on port 8000) unless the API allows it.
Add the address you serve the frontend from. Tools like curl aren't affected.

## Logging

| Variable | Default | Purpose |
|----------|---------|---------|
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING` or `ERROR` |
