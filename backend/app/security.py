import hashlib
import ipaddress
import secrets
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Cookie, Depends, HTTPException, Request, Response
from sqlalchemy import delete, func, select

from .config import settings
from .db import Db
from .models import EmailToken, LoginSession, User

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


class Limiter:
    """Allows `limit` attempts per key in `minutes`. In memory, which is enough for a single server."""

    def __init__(self, limit: int, minutes: int):
        self.limit = limit
        self.minutes = minutes
        self._attempts: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str) -> None:
        """Counts an attempt before it is checked, so parallel guesses can't slip through."""
        now = time.monotonic()
        window = self.minutes * 60
        with self._lock:
            if len(self._attempts) > 10_000:
                self._attempts = {k: v for k, v in self._attempts.items() if now - v[-1] < window}
            recent = [t for t in self._attempts.get(key, []) if now - t < window]
            if len(recent) >= self.limit:
                when = f"in {self.minutes} minutes" if self.minutes <= 60 else "tomorrow"
                raise HTTPException(429, f"Too many attempts. Try again {when}.")
            self._attempts[key] = [*recent, now]

    def clear(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._attempts.clear()
            else:
                self._attempts.pop(key, None)


# Guessing one account's password, trying many accounts, and creating accounts in bulk.
login_limiter = Limiter(limit=10, minutes=15)
login_ip_limiter = Limiter(limit=50, minutes=15)
signup_limiter = Limiter(limit=10, minutes=60)
# Emails to one address, asked for by one visitor, and in total (Brevo's free plan sends 300 a day).
email_address_limiter = Limiter(limit=3, minutes=60)
email_ip_limiter = Limiter(limit=10, minutes=60)
email_total_limiter = Limiter(limit=250, minutes=24 * 60)

report_limiter = Limiter(limit=20, minutes=60)
comment_limiter = Limiter(limit=20, minutes=60)


def client_ip(request: Request) -> str:
    """Who is calling. The proxy says, and only it can, as it must also send the secret."""
    ip = request.client.host
    if settings.proxy_secret:
        # Vercel puts the visitor first, whatever they sent themselves. The servers in between follow.
        ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return "unknown"
    # One IPv6 connection comes with a whole block of addresses.
    return str(ipaddress.ip_network(f"{ip}/64", strict=False)) if address.version == 6 else ip


ClientIp = Annotated[str, Depends(client_ip)]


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


def make_email_token(db: Db, user: User, purpose: str, lifetime: timedelta) -> str:
    db.execute(delete(EmailToken).where(EmailToken.user_id == user.id, EmailToken.expires_at < func.now()))
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(UTC) + lifetime
    db.add(EmailToken(token_hash=_digest(token), user_id=user.id, purpose=purpose, expires_at=expires_at))
    return token


def use_email_token(db: Db, token: str, purpose: str) -> User:
    user_id = db.scalar(
        delete(EmailToken)
        .where(
            EmailToken.token_hash == _digest(token),
            EmailToken.purpose == purpose,
            EmailToken.expires_at > func.now(),
        )
        .returning(EmailToken.user_id)
    )
    if not user_id:
        raise HTTPException(400, "This link has expired or was already used.")
    return db.get_one(User, user_id)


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
