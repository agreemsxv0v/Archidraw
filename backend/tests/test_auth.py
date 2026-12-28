from datetime import UTC, datetime, timedelta

from alembic import command
from alembic.config import Config
from sqlalchemy import select, update

from app.config import BACKEND, Settings
from app.db import SessionLocal
from app.models import LoginSession, User
from app.security import COOKIE

from .conftest import PASSWORD


def login(client, password=PASSWORD, email="ann@example.com"):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_health(browser):
    assert browser().get("/api/health").json() == {"status": "ok"}
    assert browser().get("/api/health/db").json() == {"status": "ok"}


def test_models_match_migrations():
    command.check(Config(BACKEND / "alembic.ini"))


def test_hosted_database_urls_use_our_driver():
    for scheme in ("postgres", "postgresql"):
        assert Settings(database_url=f"{scheme}://u:p@h/d").database_url == "postgresql+psycopg://u:p@h/d"


def test_signup_login_logout(browser, ann):
    assert ann.get("/api/auth/me").json()["email"] == "ann@example.com"
    token = ann.cookies[COOKIE]
    assert ann.post("/api/auth/logout").status_code == 204
    assert ann.get("/api/auth/me").status_code == 401
    # The old cookie is dead on the server too, not just forgotten by the browser.
    assert browser().get("/api/auth/me", headers={"Cookie": f"{COOKIE}={token}"}).status_code == 401
    assert login(ann, email="ANN@Example.com").status_code == 200
    assert ann.get("/api/auth/me").status_code == 200


def test_name_is_kept(browser):
    client = browser()
    body = {"name": "  अनु Sharma ", "email": "anu@example.com", "password": PASSWORD}
    assert client.post("/api/auth/signup", json=body).json()["name"] == "अनु Sharma"
    assert client.get("/api/auth/me").json()["name"] == "अनु Sharma"
    assert login(browser(), email="anu@example.com").json()["name"] == "अनु Sharma"


def test_cookie_is_protected(browser, ann):
    cookie = login(browser()).headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=lax" in cookie


def test_secrets_are_hashed(ann):
    with SessionLocal() as db:
        assert db.scalar(select(User.password_hash)).startswith("$argon2id$")
        assert db.scalar(select(LoginSession.token_hash)) != ann.cookies[COOKIE]


def test_expired_session(ann):
    with SessionLocal() as db:
        db.execute(update(LoginSession).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    assert ann.get("/api/auth/me").status_code == 401


def test_bad_signups(browser, ann):
    def signup(email, password=PASSWORD, name="New"):
        body = {"name": name, "email": email, "password": password}
        return browser().post("/api/auth/signup", json=body)

    assert signup("Ann@example.com").status_code == 409
    bad_email = signup("a@b")
    assert (bad_email.status_code, bad_email.json()["detail"]) == (422, "Please enter a valid email address.")
    for name in ("   ", "x" * 121):
        no_name = signup("new@example.com", name=name)
        assert no_name.status_code == 422
        assert "enter a name" in no_name.json()["detail"]
    short = signup("new@example.com", "hunter2")
    assert short.status_code == 422
    assert "hunter2" not in short.text


def test_wrong_password_and_unknown_email_look_the_same(browser, ann):
    wrong, unknown = login(browser(), "nope"), login(browser(), "nope", "who@example.com")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_password_guessing_is_limited(browser, ann):
    for _ in range(10):
        assert login(browser(), "nope").status_code == 401
    assert login(browser()).status_code == 429


def test_other_sites_cannot_make_changes(ann):
    assert ann.post("/api/auth/logout", headers={"Origin": "https://evil.example"}).status_code == 403
    assert ann.get("/api/auth/me").status_code == 200
    assert ann.post("/api/auth/logout", headers={"Origin": "http://localhost:5173"}).status_code == 204
