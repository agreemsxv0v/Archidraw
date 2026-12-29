import secrets

from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.background import BackgroundTask

from . import reports
from .config import settings
from .db import Db
from .routes import auth, comments, projects
from .schemas import ErrorIn
from .security import ClientIp, report_limiter

app = FastAPI(title="Archidraw", docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")


class LimitBody:
    """Refuses oversized requests before they fill the server's memory."""

    def __init__(self, app):
        self.app = app
        # JSON can grow a little when re-encoded, so leave the exact check to each route.
        self.limit = max(settings.max_file_bytes, settings.max_page_bytes) + 1024 * 1024

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        size = 0

        async def limited():
            nonlocal size
            message = await receive()
            size += len(message.get("body", b""))
            if size > self.limit:
                raise HTTPException(413, "This request is too large.")
            return message

        await self.app(scope, limited, send)


app.add_middleware(LimitBody)


@app.middleware("http")
async def protect(request: Request, call_next):
    """Refuses requests that skip our proxy, and changes requested by other websites."""
    if settings.proxy_secret and request.url.path != "/api/health":
        given = request.headers.get("x-proxy-secret", "")
        if not secrets.compare_digest(given.encode(), settings.proxy_secret.encode()):
            return JSONResponse({"detail": "Please use the website."}, 403)
    origin = request.headers.get("origin")
    if request.method not in ("GET", "HEAD", "OPTIONS") and origin and origin not in settings.allowed_origins:
        return JSONResponse({"detail": "Requests from this site aren't allowed."}, 403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(RequestValidationError)
async def invalid(_: Request, error: RequestValidationError):
    # Leaves out the submitted values, which FastAPI would send back, passwords included.
    problems = [{"field": ".".join(map(str, e["loc"][1:])), "message": e["msg"]} for e in error.errors()]
    messages = {
        "email": "Please enter a valid email address.",
        "name": "Please enter a name, up to 120 characters.",
    }
    detail = next((messages[p["field"]] for p in problems if p["field"] in messages), None)
    return JSONResponse({"detail": detail or "Some of the data isn't valid.", "problems": problems}, 422)


@app.exception_handler(Exception)
async def broken(request: Request, error: Exception):
    route = request.scope.get("route")
    where = f"{request.method} {getattr(route, 'path', 'an unknown address')}"
    task = BackgroundTask(reports.record_exception, where, error)
    return JSONResponse({"detail": "Something went wrong here. Please try again."}, 500, background=task)


app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(projects.shared)
app.include_router(comments.router)


@app.post("/api/errors", status_code=204)
def report_error(body: ErrorIn, ip: ClientIp, after: BackgroundTasks) -> None:
    """From the app in someone's browser, logged in or not."""
    report_limiter.hit(ip)
    after.add_task(reports.record, body.message, body.details)


@app.get("/api/health")
def health():
    """For uptime checks. Leaves the database alone so it can sleep."""
    return {"status": "ok"}


@app.get("/api/health/db")
def database_health(db: Db):
    db.execute(text("select 1"))
    return {"status": "ok"}
