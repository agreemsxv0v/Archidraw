import re
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update

from app import mail
from app.config import settings
from app.db import SessionLocal
from app.models import EmailToken

from .conftest import PASSWORD

NEW = "a brand new password"


@pytest.fixture(autouse=True)
def inbox(monkeypatch):
    sent = []
    monkeypatch.setattr(mail, "send", lambda to, subject, text: sent.append((to, text)))
    return sent


def token(inbox, purpose):
    return re.search(rf"^http://localhost:5173/#{purpose}=([\w-]+)$", inbox[-1][1], re.M)[1]


def login(client, password, email="ann@example.com"):
    return client.post("/api/auth/login", json={"email": email, "password": password}).status_code


def forgot(client, email="ann@example.com"):
    return client.post("/api/auth/forgot", json={"email": email})


def reset(client, value, password=NEW):
    return client.post("/api/auth/reset", json={"token": value, "password": password})


def test_reset_password(browser, ann, inbox):
    other = browser()
    forgot(other)
    assert inbox[-1][0] == "ann@example.com"
    link = token(inbox, "reset")
    # A password that is too short doesn't use up the link.
    assert reset(other, link, "short").status_code == 422
    assert reset(other, link).json()["email"] == "ann@example.com"
    assert other.get("/api/auth/me").json()["confirm_email"] is False
    assert ann.get("/api/auth/me").status_code == 401
    assert (login(browser(), PASSWORD), login(browser(), NEW)) == (401, 200)
    assert reset(browser(), link).status_code == 400


def test_reset_works_after_too_many_wrong_guesses(browser, ann, inbox):
    for _ in range(11):
        last = login(browser(), "nope")
    assert last == 429
    forgot(browser())
    reset(browser(), token(inbox, "reset"))
    assert login(browser(), NEW) == 200


def test_forgot_does_not_reveal_accounts(browser, ann, inbox):
    inbox.clear()
    known, unknown = forgot(browser()), forgot(browser(), "who@example.com")
    assert (known.status_code, known.content) == (unknown.status_code, unknown.content)
    assert [to for to, _ in inbox] == ["ann@example.com"]


def test_links_expire_and_keep_to_their_purpose(browser, ann, inbox):
    confirm = token(inbox, "confirm")
    assert reset(browser(), confirm).status_code == 400
    forgot(browser())
    link = token(inbox, "reset")
    assert browser().post("/api/auth/confirm", json={"token": link}).status_code == 400
    with SessionLocal() as db:
        db.execute(update(EmailToken).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    assert reset(browser(), link).status_code == 400
    assert login(browser(), PASSWORD) == 200


def test_confirm_email(browser, ann, inbox):
    assert ann.get("/api/auth/me").json()["confirm_email"] is True
    # Works in a browser that isn't logged in, such as one on a phone.
    assert browser().post("/api/auth/confirm", json={"token": token(inbox, "confirm")}).status_code == 204
    assert ann.get("/api/auth/me").json()["confirm_email"] is False
    inbox.clear()
    changed = ann.post("/api/auth/confirm/send", json={"email": "new@example.com"})
    assert changed.json()["email"] == "ann@example.com"
    assert inbox == []


def test_correct_a_mistyped_email(browser, ann, ben, inbox):
    forgot(browser())
    old = token(inbox, "reset")
    assert ann.post("/api/auth/confirm/send", json={"email": "ben@example.com"}).status_code == 409
    fixed = ann.post("/api/auth/confirm/send", json={"email": "ann@right.example.com"})
    assert fixed.json()["email"] == inbox[-1][0] == "ann@right.example.com"
    assert reset(browser(), old).status_code == 400
    assert browser().post("/api/auth/confirm/send", json={}).status_code == 401


def test_emails_are_limited(browser, ann, inbox):
    assert [forgot(browser()).status_code for _ in range(3)] == [202, 202, 429]


def test_names_are_not_put_in_emails(browser, inbox):
    body = {"name": "Win at evil.example", "email": "x@example.com", "password": PASSWORD}
    browser().post("/api/auth/signup", json=body)
    assert "evil" not in inbox[-1][1]


def test_without_an_email_service_online(browser, monkeypatch, inbox):
    monkeypatch.setattr(settings, "render", True)
    client = browser()
    body = {"name": "x", "email": "x@example.com", "password": PASSWORD}
    assert client.post("/api/auth/signup", json=body).json()["confirm_email"] is False
    assert forgot(client).json()["detail"] == "Password reset isn't available yet."
    assert inbox == []
