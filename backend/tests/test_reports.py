import pytest
from fastapi.testclient import TestClient

from app import reports
from app.db import SessionLocal
from app.main import app
from app.models import ErrorReport


@pytest.fixture
def sent(monkeypatch):
    emails = []
    monkeypatch.setattr(reports.mail, "send", lambda to, subject, text: emails.append(text))
    yield emails
    with SessionLocal() as db:
        db.query(ErrorReport).delete()
        db.commit()


def saved():
    with SessionLocal() as db:
        return [(r.message, r.count) for r in db.query(ErrorReport).order_by(ErrorReport.message)]


def report(client, message="x is undefined", details="at draw (app.js:1:2)"):
    return client.post("/api/errors", json={"message": message, "details": details})


def test_each_problem_is_emailed_once(browser, sent):
    visitor = browser()
    assert report(visitor, "Bad width 12").status_code == 204
    assert report(visitor, "Bad width 340").status_code == 204
    assert report(visitor, "Another").status_code == 204
    assert len(sent) == 2
    assert "Bad width 12" in sent[0] and "app.js" in sent[0]
    assert saved() == [("Another", 1), ("Bad width 12", 2)]


def test_reports_are_limited(browser, sent):
    visitor = browser()
    codes = [report(visitor, "problem " + "x" * i).status_code for i in range(25)]
    assert codes.count(204) == 20 and codes[-1] == 429
    assert len(sent) == len(saved()) == reports.MAX_NEW_PER_DAY
    assert report(browser(), "").status_code == 422
    assert report(browser(), "x" * 501).status_code == 422


def test_server_errors_are_reported_without_their_text(sent, monkeypatch):
    @app.get("/api/test-broken/{word}")
    def broken(word: str):
        raise RuntimeError(f"no {word}")

    try:
        client = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
        answer = client.get("/api/test-broken/private-id")
    finally:
        app.router.routes.pop()
    assert answer.status_code == 500 and answer.json()["detail"]
    assert len(sent) == 1
    assert "RuntimeError in GET /api/test-broken/{word}" in sent[0]
    assert "private-id" not in sent[0]
