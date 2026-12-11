# app/embeddings.py
from app import config
from app.openai_client import client


def get_embedding(text: str) -> list[float]:
    """Generate embedding for a single text."""
    if not text.strip():
        raise ValueError("Cannot embed empty text")
    response = client.embeddings.create(
        model=config.EMBEDDING_MODEL,
        input=text
    )
    return response.data[0].embedding


def get_embeddings_batch(texts: list[str]) -> list[list[float]]:
    """
    Generate embeddings for many texts, sending them in groups of
    EMBEDDING_BATCH_SIZE so large documents stay under the API's
    per-request limits. Returns one embedding per input, in order.
    """
    if any(not t.strip() for t in texts):
        raise ValueError("Cannot embed empty text")

    embeddings = []
    size = config.EMBEDDING_BATCH_SIZE
    for start in range(0, len(texts), size):
        response = client.embeddings.create(
            model=config.EMBEDDING_MODEL,
            input=texts[start:start + size]
        )
        ordered = sorted(response.data, key=lambda item: item.index)
        embeddings.extend(item.embedding for item in ordered)
    return embeddings
