# app/chunker.py
import re

from app import config


def _split_paragraphs(text: str, max_words: int) -> list[str]:
    """Split text on blank lines; break any paragraph longer than max_words into pieces."""
    pieces = []
    for para in text.split('\n\n'):
        words = para.split()
        if not words:
            continue  # drop empty / whitespace-only paragraphs
        if len(words) <= max_words:
            pieces.append(para.strip())
        else:
            for start in range(0, len(words), max_words):
                pieces.append(' '.join(words[start:start + max_words]))
    return pieces


def _overlap_tail(chunk: str, overlap: int) -> list[str]:
    """Last `overlap` words of a chunk, but never more than half of it."""
    words = chunk.split()
    n = min(overlap, len(words) // 2)
    return words[-n:] if n > 0 else []


def chunk_document(
    text: str,
    chunk_size: int = config.CHUNK_SIZE,
    overlap: int = config.CHUNK_OVERLAP,
) -> list[str]:
    """
    Split document into chunks of at most `chunk_size` words, trying to respect
    paragraph boundaries. Each chunk after the first starts with up to `overlap`
    words from the end of the previous one. Never returns empty chunks.
    """
    if chunk_size <= 0:
        raise ValueError("chunk_size must be positive")
    if not 0 <= overlap < chunk_size:
        raise ValueError("overlap must be >= 0 and smaller than chunk_size")

    # Clean the text
    text = re.sub(r'\n{3,}', '\n\n', text)  # Normalize multiple newlines
    text = re.sub(r'[ \t]{2,}', ' ', text)  # Normalize spaces

    # Pieces are capped at chunk_size - overlap so a piece plus the overlap
    # carried from the previous chunk always fits in chunk_size.
    paragraphs = _split_paragraphs(text, chunk_size - overlap)

    chunks = []
    current_chunk = []
    current_length = 0

    for para in paragraphs:
        para_length = len(para.split())

        if current_chunk and current_length + para_length > chunk_size:
            # Save current chunk and start a new one with overlap from it
            chunks.append('\n\n'.join(current_chunk))
            tail = _overlap_tail(chunks[-1], overlap)
            current_chunk = [' '.join(tail)] if tail else []
            current_length = len(tail)

        current_chunk.append(para)
        current_length += para_length

    # Don't forget the last chunk
    if current_chunk:
        chunks.append('\n\n'.join(current_chunk))

    return chunks
