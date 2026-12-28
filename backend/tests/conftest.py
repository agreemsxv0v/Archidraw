import os
import tempfile
from pathlib import Path

import psycopg
import pytest

# Tests wipe their database, so they always use their own, never the one in .env.
SERVER = os.environ.get("TEST_SERVER_URL", "postgresql://archidraw:archidraw@127.0.0.1:5432")
os.environ["DATABASE_URL"] = f"{SERVER}/archidraw_test"
os.environ["COOKIE_SECURE"] = "true"
os.environ["STORAGE_DIR"] = tempfile.mkdtemp(prefix="archidraw-test-")

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import security  # noqa: E402  # noqa: E402
from app.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402

PASSWORD = "correct horse battery"


@pytest.fixture(scope="session", autouse=True)
def database():
    with psycopg.connect(f"{SERVER}/postgres", autocommit=True, connect_timeout=5) as connection:
        connection.execute("drop database if exists archidraw_test with (force)")
        connection.execute("create database archidraw_test")
    command.upgrade(Config(Path(__file__).parent.parent / "alembic.ini"), "head")
    yield
    engine.dispose()


@pytest.fixture(autouse=True)
def clean():
    yield
    for limiter in vars(security).values():
        if isinstance(limiter, security.Limiter):
            limiter.clear()
    with SessionLocal() as db:
        db.query(User).delete()  # Everything else belongs to a user.
        db.commit()


@pytest.fixture
def browser():
    """Makes browsers that aren't logged in."""
    return lambda: TestClient(app, base_url="https://testserver")


@pytest.fixture
def signed_up(browser):
    def make(email):
        client = browser()
        assert (
            client.post(
                "/api/auth/signup", json={"name": "Someone", "email": email, "password": PASSWORD}
            ).status_code
            == 201
        )
        return client

    return make


@pytest.fixture
def ann(signed_up):
    return signed_up("ann@example.com")


@pytest.fixture
def ben(signed_up):
    return signed_up("ben@example.com")
