"""
Suggests a report category from its description.

A small scikit-learn text classifier (TF-IDF of word and character pieces + logistic regression).
It is trained, when the service starts, on SYNTHETIC examples that the developers wrote
(app/training/category_examples.csv). There is no real incident data yet, so its suggestions are
only hints: the person reporting always chooses the category, and a weak suggestion is not shown.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion, Pipeline

EXAMPLES_FILE = Path(__file__).parent / "training" / "category_examples.csv"
CATEGORIES = ("HARASSMENT", "STALKING", "POOR_LIGHTING", "UNSAFE_CROWD", "OTHER")
MODEL_VERSION = "synthetic-v1"

# A suggestion is only made when the model is at least this sure, and the text has some substance.
MIN_CONFIDENCE = 0.45
MIN_TEXT_CHARS = 12


@dataclass(frozen=True)
class Suggestion:
    category: str
    confidence: float


def load_examples(path: Path = EXAMPLES_FILE) -> tuple[list[str], list[str]]:
    """Texts and labels from the examples file. Lines starting with # are comments."""
    with path.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(line for line in f if not line.startswith("#")))
    for row in rows:
        if row["category"] not in CATEGORIES:
            raise ValueError(f"Unknown category in examples: {row['category']!r}")
    return [r["text"] for r in rows], [r["category"] for r in rows]


def build_pipeline() -> Pipeline:
    """Word pieces catch meaning; character pieces cope with typos and Hinglish spellings."""
    features = FeatureUnion(
        [
            ("words", TfidfVectorizer(lowercase=True, ngram_range=(1, 2), sublinear_tf=True)),
            ("chars", TfidfVectorizer(lowercase=True, analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True)),
        ]
    )
    return Pipeline([("features", features), ("model", LogisticRegression(max_iter=2000, alpha=0.2))])


@lru_cache(maxsize=1)
def trained_model() -> Pipeline:
    texts, labels = load_examples()
    return build_pipeline().fit(texts, labels)


def example_count() -> int:
    return len(load_examples()[0])


def suggest_category(text: str) -> Suggestion | None:
    """The most likely category, or None when the text is too short or the model is unsure."""
    cleaned = " ".join(text.split())
    if len(cleaned) < MIN_TEXT_CHARS:
        return None
    model = trained_model()
    probabilities = model.predict_proba([cleaned])[0]
    best = int(probabilities.argmax())
    confidence = float(probabilities[best])
    if confidence < MIN_CONFIDENCE:
        return None
    return Suggestion(category=str(model.classes_[best]), confidence=round(confidence, 2))
