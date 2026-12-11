# app/database.py
from contextlib import contextmanager

import psycopg2
from psycopg2.extras import RealDictCursor

from app import config


@contextmanager
def get_db():
    """
    Open a connection for one unit of work.

    Commits if the block finishes, rolls back if it raises, and always closes
    the connection.
    """
    conn = psycopg2.connect(config.DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with get_db() as conn, conn.cursor() as cur:
        # Enable pgvector
        cur.execute("CREATE EXTENSION IF NOT EXISTS vector")

        # Documents table
        cur.execute("""
            CREATE TABLE IF NOT EXISTS documents (
                id SERIAL PRIMARY KEY,
                filename TEXT NOT NULL,
                status TEXT DEFAULT 'processing',
                created_at TIMESTAMP DEFAULT NOW()
            )
        """)

        # Chunks table with embeddings
        cur.execute(f"""
            CREATE TABLE IF NOT EXISTS chunks (
                id SERIAL PRIMARY KEY,
                document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
                content TEXT NOT NULL,
                embedding vector({config.EMBEDDING_DIM}),
                chunk_index INTEGER
            )
        """)

        # Index for fast similarity search
        cur.execute("""
            CREATE INDEX IF NOT EXISTS chunks_embedding_idx
            ON chunks USING ivfflat (embedding vector_cosine_ops)
            WITH (lists = 100)
        """)
