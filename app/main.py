# app/main.py
import io
import json
import logging
import os
from contextlib import asynccontextmanager

import pdfplumber
from fastapi import FastAPI, UploadFile, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from psycopg2.extras import execute_values

from app import config  # loads .env before anything else
from app.database import get_db, init_db
from app.chunker import chunk_document
from app.embeddings import get_embeddings_batch
from app.models import QuestionRequest, AnswerResponse
from app.rag import ask, retrieve_context, stream_answer, unique_sources

logging.basicConfig(
    level=config.LOG_LEVEL,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

ALLOWED_EXTENSIONS = {".txt", ".md", ".pdf"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize database on startup
    init_db()
    yield


app = FastAPI(title="Doc Q&A - RAG Agent", lifespan=lifespan)

# Let the browser frontend (a different origin) call the API
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


def extract_text(extension: str, content: bytes) -> str:
    """Turn uploaded bytes into plain text. Raises HTTPException(400) on unreadable files."""
    if extension == ".pdf":
        try:
            with pdfplumber.open(io.BytesIO(content)) as pdf:
                pages = [page.extract_text() or "" for page in pdf.pages]
        except Exception as e:
            raise HTTPException(400, "Could not read this PDF. It may be damaged or encrypted.") from e
        # Blank line between pages so the chunker treats them as separate paragraphs
        return "\n\n".join(p for p in pages if p.strip())

    try:
        return content.decode("utf-8-sig")  # utf-8-sig also strips a BOM if present
    except UnicodeDecodeError:
        raise HTTPException(400, "Text files must be UTF-8 encoded.")


# Background task for document processing
def process_document(doc_id: int, content: str, filename: str):
    try:
        # Chunk and embed before opening a DB connection (these can be slow)
        chunks = chunk_document(content)
        if not chunks:
            raise ValueError("Document produced no chunks")
        embeddings = get_embeddings_batch(chunks)

        # Store chunks and mark ready in one transaction: all or nothing
        with get_db() as conn, conn.cursor() as cur:
            execute_values(
                cur,
                """INSERT INTO chunks (document_id, content, embedding, chunk_index)
                   VALUES %s""",
                [(doc_id, chunk, embedding, i)
                 for i, (chunk, embedding) in enumerate(zip(chunks, embeddings))],
                template="(%s, %s, %s::vector, %s)",
            )
            cur.execute(
                "UPDATE documents SET status = 'ready' WHERE id = %s",
                (doc_id,)
            )

        logger.info("Processed %s: %d chunks", filename, len(chunks))

    except Exception:
        # get_db() already rolled back any partial inserts; record the failure
        # in a fresh transaction.
        logger.exception("Failed to process %s", filename)
        try:
            with get_db() as conn, conn.cursor() as cur:
                cur.execute(
                    "UPDATE documents SET status = 'failed' WHERE id = %s",
                    (doc_id,)
                )
        except Exception:
            logger.exception("Could not mark document %s as failed", doc_id)


# Endpoints are plain `def` (not `async def`) because the DB and OpenAI calls
# block; FastAPI runs `def` endpoints in a thread pool so they don't stall the server.

@app.post("/upload")
def upload_document(file: UploadFile, background_tasks: BackgroundTasks):
    """Upload a document for processing."""
    filename = file.filename or ""
    extension = os.path.splitext(filename)[1].lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(400, f"File type not supported. Use: {sorted(ALLOWED_EXTENSIONS)}")

    content = file.file.read()
    if not content:
        raise HTTPException(400, "The file is empty.")

    text = extract_text(extension, content)
    if not text.strip():
        raise HTTPException(
            400,
            "No text could be extracted from this file. "
            "Scanned PDFs need OCR, which isn't supported yet.",
        )

    # Create document record
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO documents (filename) VALUES (%s) RETURNING id",
            (filename,)
        )
        doc_id = cur.fetchone()["id"]

    # Process in background
    background_tasks.add_task(process_document, doc_id, text, filename)

    return {"message": "Document uploaded", "document_id": doc_id, "status": "processing"}


@app.get("/documents")
def list_documents():
    """List all uploaded documents and their status."""
    with get_db() as conn, conn.cursor() as cur:
        cur.execute("SELECT id, filename, status, created_at FROM documents ORDER BY created_at DESC")
        return cur.fetchall()


@app.post("/ask", response_model=AnswerResponse)
def ask_question(request: QuestionRequest):
    """Ask a question about the uploaded documents."""
    history = [m.model_dump() for m in request.chat_history or []]
    result = ask(request.question, history)
    return AnswerResponse(
        answer=result["answer"],
        sources=result["sources"]
    )


def _sse(event: str, data: dict) -> str:
    """Format one Server-Sent Event. Data is JSON so newlines in text are safe."""
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.post("/ask/stream")
def ask_question_stream(request: QuestionRequest):
    """
    Ask a question and stream the answer as Server-Sent Events:
    `sources` once, `token` for each piece of text, then `done` (or `error`).
    """
    history = [m.model_dump() for m in request.chat_history or []]

    # Retrieve before the stream starts, so a DB/OpenAI failure here is a normal
    # HTTP 500 instead of a broken stream.
    chunks = retrieve_context(request.question)

    def events():
        yield _sse("sources", {"sources": unique_sources(chunks)})
        try:
            for text in stream_answer(request.question, chunks, history):
                yield _sse("token", {"text": text})
        except Exception:
            logger.exception("Streaming answer failed")
            yield _sse("error", {"message": "The answer could not be completed. Please try again."})
            return
        yield _sse("done", {})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",  # stop nginx-style proxies from buffering the stream
        },
    )
