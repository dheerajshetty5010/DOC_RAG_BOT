# app/rag.py
import logging
from typing import Iterator

from app import config
from app.database import get_db
from app.embeddings import get_embedding
from app.openai_client import client

logger = logging.getLogger(__name__)

def retrieve_context(
    query: str,
    top_k: int = config.RETRIEVAL_TOP_K,
    threshold: float = config.RETRIEVAL_THRESHOLD,
) -> list[dict]:
    """Find the top_k closest chunks, then keep those at or above threshold."""
    query_embedding = get_embedding(query)

    # The threshold is applied in Python rather than SQL so every top_k score
    # can be logged, including the ones that get rejected (useful for tuning).
    with get_db() as conn, conn.cursor() as cur:
        cur.execute("""
            SELECT
                c.content,
                d.filename,
                1 - (c.embedding <=> %(embedding)s::vector) AS similarity
            FROM chunks c
            JOIN documents d ON c.document_id = d.id
            WHERE d.status = 'ready'
            ORDER BY c.embedding <=> %(embedding)s::vector
            LIMIT %(top_k)s
        """, {"embedding": query_embedding, "top_k": top_k})
        rows = cur.fetchall()

    logger.info(
        "Retrieval for %r: scores=%s threshold=%s",
        query[:80], [round(r["similarity"], 3) for r in rows], threshold,
    )

    return [
        {"content": row["content"], "source": row["filename"], "similarity": row["similarity"]}
        for row in rows
        if row["similarity"] >= threshold
    ]

NO_CONTEXT_ANSWER = "I couldn't find relevant information in the uploaded documents to answer your question."

SYSTEM_PROMPT = """You are a helpful assistant that answers questions based on the provided documents.

RULES:
- Only answer based on the provided context
- If the context doesn't contain the answer, say so
- Be concise but complete
- Mention which document(s) the information came from
- If asked a follow-up question, use the conversation history for context"""


def unique_sources(context_chunks: list[dict]) -> list[str]:
    """Source filenames without duplicates, in retrieval order (most similar first)."""
    return list(dict.fromkeys(c["source"] for c in context_chunks))


def build_messages(query: str, context_chunks: list[dict], chat_history: list = None) -> list[dict]:
    """Build the chat messages: system prompt, recent history, then context + question."""
    context = "\n\n---\n\n".join([
        f"[Source: {c['source']}]\n{c['content']}"
        for c in context_chunks
    ])

    messages = [{"role": "system", "content": SYSTEM_PROMPT}]

    # Add chat history for follow-ups (guard: a [-0:] slice would keep everything)
    if chat_history and config.CHAT_HISTORY_MESSAGES > 0:
        messages.extend(chat_history[-config.CHAT_HISTORY_MESSAGES:])

    # Add current query with context
    messages.append({
        "role": "user",
        "content": f"""Based on these documents:

{context}

---

Question: {query}"""
    })
    return messages


def _chat_params() -> dict:
    return {
        "model": config.CHAT_MODEL,
        "temperature": config.CHAT_TEMPERATURE,  # Lower = more focused
        "max_tokens": config.CHAT_MAX_TOKENS,
    }


def generate_answer(query: str, context_chunks: list[dict], chat_history: list = None) -> str:
    """Generate the full answer in one call."""
    if not context_chunks:
        return NO_CONTEXT_ANSWER

    response = client.chat.completions.create(
        messages=build_messages(query, context_chunks, chat_history),
        **_chat_params(),
    )
    return response.choices[0].message.content


def stream_answer(query: str, context_chunks: list[dict], chat_history: list = None) -> Iterator[str]:
    """Generate the answer piece by piece, yielding text as the model produces it."""
    if not context_chunks:
        yield NO_CONTEXT_ANSWER
        return

    # The `with` closes the OpenAI connection if the client disconnects early.
    with client.chat.completions.create(
        messages=build_messages(query, context_chunks, chat_history),
        stream=True,
        **_chat_params(),
    ) as stream:
        for event in stream:
            if event.choices and event.choices[0].delta.content:
                yield event.choices[0].delta.content


def ask(query: str, chat_history: list = None) -> dict:
    """Main RAG function: retrieve and generate."""
    chunks = retrieve_context(query)
    answer = generate_answer(query, chunks, chat_history)
    return {
        "answer": answer,
        "sources": unique_sources(chunks),
        "chunks_used": len(chunks)
    }
