# Archidraw backend

FastAPI and PostgreSQL. Stores each user's projects, pages and images.

## Run it

You need [uv](https://docs.astral.sh/uv/) and Docker Desktop (running).

    cp .env.example .env
    docker compose up -d --wait
    uv run alembic upgrade head
    uv run uvicorn app.main:app --reload --port 8001

Then open http://localhost:8001/api/docs to see and try every endpoint.

    uv run pytest          # tests, in their own database
    uv run ruff check .    # lint
    docker compose stop    # stop the database; its data is kept

To put it online, follow [DEPLOY.md](../DEPLOY.md).

While developing, emails aren't sent: they are printed where the server runs, links included.

## Where things are

| File | Purpose |
|---|---|
| `app/main.py` | App setup, request size limit, protection from other sites |
| `app/routes/auth.py` | Sign up, log in, reset a password, confirm an email, delete an account |
| `app/routes/projects.py` | Projects, pages and images, and view-only links to them |
| `app/routes/comments.py` | Comments on shared projects |
| `app/security.py` | Password hashing, sessions, login limits |
| `app/mail.py` | Sending email |
| `app/reports.py` | Emails `MAIL_FROM` once about each new problem, in the app or on the server |
| `app/models.py` | Database tables |
| `app/storage.py` | Where image bytes are kept: a folder here, S3-compatible storage online |
| `app/config.py` | Settings, read from `.env` |
| `migrations/` | Database changes |

After changing `app/models.py`, run `uv run alembic revision --autogenerate -m "what changed"`, read the new file, then run `uv run alembic upgrade head`.

## How saving works

The browser picks project, page and image ids. Every save sends the `base_version` it started from (0 for something new). If the stored version has moved on, the answer is 409 and nothing is overwritten.

Upload images before saving the page that uses them. The answer to a page save lists any `missing_files`. Images that no page uses are removed after a day.
