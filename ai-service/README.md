# SafeHerAI AI service

An **internal helper** that reads the text of a report and returns:

1. **Personal details it seems to contain**: phone numbers, emails, Aadhaar- and PAN-like
   numbers, vehicle numbers and address details. These are plain **rules** for Indian formats,
   not a model. Only the kind and position are returned, never the text itself.
2. **A suggested category**, from a small scikit-learn model, or nothing if it is unsure.
   The model is trained on **synthetic examples written by the developers**
   (`app/training/category_examples.csv`). There is no real incident data yet.

What it never does: decide anything, store or log the text, rate an area or route as safe,
or take part in SOS, Safe Walk or alerts. Those features never call it.

See `docs/ml/category-model.md` for the model card and its honest limits.

## Run it on your Mac (Python, no Docker)

One-time setup, from the repo root:

```bash
cd ai-service
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
```

The service needs a shared secret that only the backend knows. Add one to the **root** `.env`
(the command below never prints it):

```bash
grep -q '^AI_SERVICE_TOKEN=' .env || echo "AI_SERVICE_TOKEN=$(openssl rand -hex 32)" >> .env
```

Start it (it listens on this computer only, port 8000):

```bash
bash ai-service/run.sh
```

## How the backend uses it

When both are running, the backend:

- sends each saved report's text to `/v1/analyze-text` in the background (every 15 seconds) and
  stores only the hints (kinds of details found, suggested category) for moderators;
- offers `POST /api/v1/text-check` to the app, for a gentle note while someone types.

If this service is stopped, reports, SOS and Safe Walk all keep working; there are just no hints.
Reports saved meanwhile get their hints once the service is back.

## Tests and evaluation

```bash
cd ai-service
.venv/bin/python -m pytest -q
.venv/bin/python scripts/evaluate_category.py
```

The evaluation prints results on the **synthetic** examples only. It is not real-world accuracy.

## API

| Method | Path | Token | What it does |
|---|---|---|---|
| GET | `/health` | no | `{"status":"UP","categoryModel":{...}}` |
| POST | `/v1/analyze-text` | `X-Internal-Token` | `{"text": "..."}` (1 to 1000 characters) |

Example answer:

```json
{
  "personalInfo": [{"kind": "VEHICLE", "start": 7, "end": 20}, {"kind": "PHONE", "start": 41, "end": 52}],
  "personalInfoKinds": ["PHONE", "VEHICLE"],
  "suggestedCategory": {"category": "STALKING", "confidence": 0.86},
  "categoryModel": {"version": "synthetic-v1", "trainedOn": "125 synthetic examples written by the developers"}
}
```
