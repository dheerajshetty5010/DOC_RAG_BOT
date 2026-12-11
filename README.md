# 🤖 Doc Q&A - RAG Agent

A document question-answering app: a FastAPI backend and a Next.js chat interface.
Upload documents (`.txt`, `.md`, `.pdf`), then ask questions about them in plain
English. Answers are grounded in the uploaded content and cite the documents they
came from.

It uses **Retrieval-Augmented Generation (RAG)**: documents are split into chunks,
each chunk is turned into an embedding (a vector) with OpenAI and stored in Postgres
with [pgvector](https://github.com/pgvector/pgvector). For each question, the most
similar chunks are retrieved and handed to a chat model, which writes the answer
using only that context.

![Doc Q&A - RAG Agent answering questions about an uploaded handbook, with the source document highlighted under each answer](docs/images/conversation.png)

## Screenshots

These come from a real run: Supabase Postgres with pgvector, OpenAI
`text-embedding-3-small` and `gpt-4o-mini`, and the sample
[handbook](samples/handbook.md).

| Answer streaming in | Small screens and unrelated questions |
|---|---|
| ![An answer appearing word by word, with a highlighter cursor at the end](docs/images/streaming.png) | ![Mobile layout; a question the documents can't answer gets a clear "couldn't find" reply](docs/images/mobile.png) |

| Ready to ask |
|---|
| ![After uploading, the document shows Ready and the page lists which files answers will come from](docs/images/ready.png) |

## Features

- Upload `.txt`, `.md` and `.pdf` files (PDF text extracted with `pdfplumber`)
- Background processing: upload returns immediately, status moves `processing` → `ready` / `failed`
- Paragraph-aware chunking with overlap
- Vector similarity search in Postgres (pgvector, cosine distance)
- Answers cite their source documents
- Streaming answers over Server-Sent Events (`/ask/stream`)
- Web chat interface (Next.js): upload and status panel, streamed answers, highlighted sources, stop and retry
- Follow-up questions using recent chat history
- Every setting configurable through `.env`

## Tech stack

| Layer        | Choice                                        |
|--------------|-----------------------------------------------|
| API          | FastAPI + Uvicorn                             |
| Database     | PostgreSQL + pgvector                         |
| Embeddings   | OpenAI `text-embedding-3-small` (1536 dims)   |
| Chat model   | OpenAI `gpt-4o-mini`                          |
| PDF parsing  | pdfplumber                                    |
| Frontend     | Next.js (App Router), React, Tailwind CSS     |

## Quick start

Requires Python 3.10+, Node.js 20+, Docker (for Postgres), and an OpenAI API key.

```powershell
# 1. Start Postgres with pgvector
docker run -d --name docqa-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=docqa -p 5432:5432 pgvector/pgvector:pg16

# 2. Create a virtual environment and install dependencies
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# 3. Configure: copy the example and put your OpenAI key in .env
Copy-Item .env.example .env

# 4. Run
uvicorn app.main:app --reload
```

Then start the chat interface in a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>, add `samples/handbook.md`, and ask "What is the
refund policy?". The API's interactive docs are at <http://localhost:8000/docs>.

Full instructions, including macOS/Linux and running Postgres without Docker, are in
[docs/SETUP.md](docs/SETUP.md).

## Documentation

| Doc | What's in it |
|-----|--------------|
| [docs/SETUP.md](docs/SETUP.md) | Installing, configuring and running the app; troubleshooting |
| [docs/API.md](docs/API.md) | Endpoints, request/response formats, example calls |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How upload and question answering work, database schema |
| [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | Every `.env` setting and how to tune retrieval |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Planned enhancements and known limitations |
| [frontend/README.md](frontend/README.md) | The chat interface: running it, structure, behaviour |

## Project structure

```text
DOC_RAG_BOT/
├── app/
│   ├── __init__.py
│   ├── main.py           # FastAPI app, endpoints, upload processing
│   ├── models.py         # Pydantic request/response models
│   ├── config.py         # All settings, loaded from .env
│   ├── database.py       # Postgres connections and schema setup
│   ├── openai_client.py  # Shared OpenAI client
│   ├── embeddings.py     # Embedding calls (batched)
│   ├── chunker.py        # Document chunking
│   └── rag.py            # Retrieval + answer generation
├── frontend/             # Next.js chat interface (see frontend/README.md)
├── docs/                 # Project documentation
├── samples/              # Sample documents for trying the API
├── requirements.txt
├── .env.example          # Template for .env
└── .env                  # Your local settings (not committed)
```

## License

MIT. See [LICENSE](LICENSE).
