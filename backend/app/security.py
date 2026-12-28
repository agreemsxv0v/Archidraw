import hashlib
import secrets
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Cookie, Depends, HTTPException, Response
from sqlalchemy import delete, func, select

from .config import settings
from .db import Db
from .models import LoginSession, User

COOKIE = "archidraw_session"

# OWASP's low-memory settings, two at a time, so logins can't exhaust a small server.
_hasher = PasswordHasher(time_cost=2, memory_cost=19 * 1024, parallelism=1)
_hashing = threading.BoundedSemaphore(2)


def hash_password(password: str) -> str:
    with _hashing:
        return _hasher.hash(password)


_DUMMY_HASH = hash_password(secrets.token_hex())


def check_password(user: User | None, password: str) -> bool:
    """Does the same work for unknown emails, so timing doesn't reveal who has an account."""
    try:
        with _hashing:
            _hasher.verify(user.password_hash if user else _DUMMY_HASH, password)
    except VerifyMismatchError:
        return False
    return user is not None


class LoginLimiter:
    """Slows down password guessing. Kept in memory, which is enough for a single server."""

    WINDOW = 15 * 60
    LIMIT = 10

    def __init__(self):
        self._attempts: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def hit(self, email: str) -> None:
        """Counts an attempt before it is checked, so parallel guesses can't slip through."""
        now = time.monotonic()
        with self._lock:
            if len(self._attempts) > 10_000:
                self._attempts = {k: v for k, v in self._attempts.items() if now - v[-1] < self.WINDOW}
            recent = [t for t in self._attempts.get(email, []) if now - t < self.WINDOW]
            if len(recent) >= self.LIMIT:
                raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
            self._attempts[email] = [*recent, now]

    def clear(self, email: str | None = None) -> None:
        with self._lock:
            if email is None:
                self._attempts.clear()
            else:
                self._attempts.pop(email, None)


login_limiter = LoginLimiter()


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Db, user: User, response: Response) -> None:
    db.execute(
        delete(LoginSession).where(LoginSession.user_id == user.id, LoginSession.expires_at < func.now())
    )
    token = secrets.token_urlsafe(32)
    lifetime = timedelta(days=settings.session_days)
    db.add(LoginSession(token_hash=_digest(token), user_id=user.id, expires_at=datetime.now(UTC) + lifetime))
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(lifetime.total_seconds()),
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )


def end_session(db: Db, token: str | None, response: Response) -> None:
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == _digest(token)))
        db.commit()
    response.delete_cookie(COOKIE, httponly=True, secure=settings.cookie_secure, samesite="lax")


SessionToken = Annotated[str | None, Cookie(alias=COOKIE)]


def current_user(db: Db, token: SessionToken = None) -> User:
    user = token and db.scalar(
        select(User)
        .join(LoginSession, LoginSession.user_id == User.id)
        .where(LoginSession.token_hash == _digest(token), LoginSession.expires_at > func.now())
    )
    if not user:
        raise HTTPException(401, "Please log in.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]
