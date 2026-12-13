import os

from fastapi.testclient import TestClient

from app.main import app

TOKEN = os.environ["AI_SERVICE_TOKEN"]


def client() -> TestClient:
    return TestClient(app)


def analyze(c: TestClient, text: str, token: str | None = TOKEN):
    headers = {"X-Internal-Token": token} if token is not None else {}
    return c.post("/v1/analyze-text", json={"text": text}, headers=headers)


def test_health_needs_no_token_and_names_the_synthetic_model():
    with client() as c:
        body = c.get("/health").json()
    assert body["status"] == "UP"
    assert "synthetic" in body["categoryModel"]["trainedOn"]


def test_analyze_needs_the_internal_token():
    with client() as c:
        assert analyze(c, "hello there friends", token=None).status_code == 401
        assert analyze(c, "hello there friends", token="wrong").status_code == 401


def test_analyze_returns_kinds_and_positions_but_never_the_matched_text():
    text = "Man in MH 02 AB 1234 followed me, number 98765 43210"
    with client() as c:
        response = analyze(c, text)
    assert response.status_code == 200
    body = response.json()
    assert body["personalInfoKinds"] == ["PHONE", "VEHICLE"]
    assert [(f["kind"], text[f["start"] : f["end"]]) for f in body["personalInfo"]] == [
        ("VEHICLE", "MH 02 AB 1234"),
        ("PHONE", "98765 43210"),
    ]
    assert "98765" not in response.text and "MH 02" not in response.text
    assert body["suggestedCategory"]["category"] == "STALKING"
    assert body["categoryModel"]["version"] == "synthetic-v1"


def test_no_suggestion_is_null_not_a_guess():
    with client() as c:
        body = analyze(c, "ok").json()
    assert body["suggestedCategory"] is None
    assert body["personalInfo"] == []


def test_rejects_empty_and_too_long_text():
    with client() as c:
        assert analyze(c, "").status_code == 422
        assert analyze(c, "a" * 1001).status_code == 422


def test_no_public_api_docs():
    with client() as c:
        assert c.get("/docs").status_code == 404
        assert c.get("/openapi.json").status_code == 404


def test_refuses_to_start_without_a_proper_token(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_TOKEN", "short")
    try:
        with client():
            raise AssertionError("the service started with a short token")
    except RuntimeError as e:
        assert "AI_SERVICE_TOKEN" in str(e)
