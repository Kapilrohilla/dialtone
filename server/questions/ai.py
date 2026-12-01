"""Gemini calls of caller questions: structured JSON generation and text embeddings. Tests replace both."""
import json
import math

from django.conf import settings

EMBED_DIM = 768


def generate(system: str, prompt: str, schema: dict, model: str, timeout_s: float = 60.0) -> tuple[dict, dict]:
    """(parsed JSON object, {"input", "output"} tokens). Raises on any failure."""
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.GOOGLE_API_KEY,
                          http_options=types.HttpOptions(timeout=max(1000, int(timeout_s * 1000))))
    config = types.GenerateContentConfig(
        system_instruction=system,
        response_mime_type="application/json",
        response_json_schema=schema,
        temperature=0.2,
    )
    if "flash" in model and "2.5" in model:
        config.thinking_config = types.ThinkingConfig(thinking_budget=0)
    elif model.startswith("gemini-3"):
        config.thinking_config = types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW)
    resp = client.models.generate_content(model=model, contents=prompt, config=config)
    data = json.loads(resp.text or "{}")
    if not isinstance(data, dict):
        raise ValueError("Gemini returned something other than an object")
    u = resp.usage_metadata
    return data, {"input": getattr(u, "prompt_token_count", 0) or 0,
                  "output": getattr(u, "candidates_token_count", 0) or 0}


def embed(texts: list[str]) -> list[list[float]]:
    """One unit vector per text, in order. Raises on any failure (the caller falls back to text matching)."""
    if not texts:
        return []
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.GOOGLE_API_KEY, http_options=types.HttpOptions(timeout=30_000))
    config = types.EmbedContentConfig(task_type="SEMANTIC_SIMILARITY", output_dimensionality=EMBED_DIM)

    def call(contents):
        resp = client.models.embed_content(model=settings.QUESTION_EMBED_MODEL, contents=contents, config=config)
        return [normalize(list(e.values or [])) for e in resp.embeddings or []]

    vectors = call(texts)
    if len(vectors) != len(texts):  # the batch came back as one: one text at a time
        vectors = [(call(t) or [[]])[0] for t in texts]
    if len(vectors) != len(texts) or any(not v for v in vectors):
        raise ValueError("embedding count or size doesn't match")
    return vectors


def normalize(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v))
    return [x / n for x in v] if n else []


def cosine(a: list[float], b: list[float]) -> float:
    """Cosine of two unit vectors; 0 when either is missing or the sizes differ."""
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(x * y for x, y in zip(a, b))
