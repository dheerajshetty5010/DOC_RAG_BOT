# app/openai_client.py
"""The one OpenAI client shared by embeddings and answer generation."""
from openai import OpenAI

from app import config

client = OpenAI(api_key=config.OPENAI_API_KEY)
