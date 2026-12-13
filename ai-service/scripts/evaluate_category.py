"""
Measures the category suggester on the SYNTHETIC examples, with 5-fold cross-validation:
the model is trained on 4/5 of the examples and tested on the other 1/5, five times.

Run from ai-service/:   python scripts/evaluate_category.py

These numbers only show that the model learned the examples' wording. They are NOT a measure
of how it will do on real reports, which do not exist yet.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np  # noqa: E402
from sklearn.metrics import classification_report  # noqa: E402
from sklearn.model_selection import StratifiedKFold, cross_val_predict  # noqa: E402

from app.category import MIN_CONFIDENCE, build_pipeline, load_examples  # noqa: E402

texts, labels = load_examples()
folds = StratifiedKFold(n_splits=5, shuffle=True, random_state=7)
probabilities = cross_val_predict(build_pipeline(), texts, labels, cv=folds, method="predict_proba")
classes = sorted(set(labels))
predicted = [classes[i] for i in probabilities.argmax(axis=1)]
confident = probabilities.max(axis=1) >= MIN_CONFIDENCE
labels_arr, predicted_arr = np.array(labels), np.array(predicted)

print("=" * 72)
print(f"SYNTHETIC EVALUATION ONLY: {len(texts)} examples written by the developers, 5-fold cross-validation.")
print("This is NOT real-world accuracy. There are no real reports to measure on yet.")
print("=" * 72)
print(f"Top guess correct:            {np.mean(labels_arr == predicted_arr):.0%}")
print(f"Suggestion shown (>= {MIN_CONFIDENCE:.2f}):   {confident.mean():.0%} of examples")
if confident.any():
    print(f"Correct when shown:           {np.mean(labels_arr[confident] == predicted_arr[confident]):.0%}")
print()
print(classification_report(labels, predicted, digits=2, zero_division=0))
