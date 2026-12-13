# Model card: report category suggester (`synthetic-v1`)

## What it does
Given the text a person typed in a report, it suggests one of the five report categories:
Harassment, Stalking, Poor lighting, Unsafe crowd, Other. The person reporting **always chooses**;
the suggestion is a hint. If the model is less than 45% sure, or the text is shorter than
12 characters, it suggests nothing.

## How it works
TF-IDF features (words and 1–2 word phrases, plus 2–5 character pieces to cope with typos and
Hinglish spellings) feeding a logistic regression (scikit-learn 1.10). It is trained when the AI
service starts, in well under a second, so no model file is stored.

## Training data
**125 synthetic sentences written by the SafeHerAI developers**, 25 per category, in English with
some Hinglish (`ai-service/app/training/category_examples.csv`). They are **not real reports**.
No user data is used for training, and report texts sent to the service are not stored.

## Evaluation (synthetic only)
5-fold cross-validation on the same 125 synthetic sentences
(`python scripts/evaluate_category.py`), measured on 2026-12-13:

| Measure | Result |
|---|---|
| Top guess correct | 74% |
| Suggestion shown (confidence ≥ 0.45) | 48% of examples |
| Correct when a suggestion is shown | 88% |

**These numbers do not describe real-world performance.** They only show the model learned the
wording of sentences we wrote ourselves. Real reports will be phrased differently, in more
languages and scripts. The confidence values are not calibrated probabilities.

## Known limits
- English and romanised Hindi only; Devanagari and other Indian languages are not handled well.
- Small, hand-written training set: unusual wording may get a wrong or no suggestion.
- "Other" is also suggested for unrelated text.

## Before using real data
Only after enough real, moderator-approved reports exist, with consent and privacy review,
should the model be retrained and re-measured on real data. Until then it stays a hint.

## Personal-details detection
Not a model: regular-expression rules for Indian formats (phone, email, Aadhaar-like,
PAN-like, vehicle numbers, address details), covered by unit tests in
`ai-service/tests/test_personal_info.py`. They can miss details written in words or other scripts,
so moderators always read the text.
