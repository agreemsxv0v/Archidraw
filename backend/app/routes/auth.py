from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException, Response
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from .. import mail
from ..config import settings
from ..db import Db
from ..models import EmailToken, LoginSession, Project, StoredFile, User
from ..schemas import DeleteAccount, Forgot, Login, Reset, SendConfirmation, Signup, Token, UserOut
from ..security import (
    ClientIp,
    CurrentUser,
    SessionToken,
    check_password,
    email_address_limiter,
    email_ip_limiter,
    email_total_limiter,
    end_session,
    hash_password,
    login_ip_limiter,
    login_limiter,
    make_email_token,
    signup_limiter,
    start_session,
    use_email_token,
)
from ..storage import discard

router = APIRouter(prefix="/api/auth", tags=["auth"])

RESET_LIFETIME = timedelta(minutes=30)
CONFIRM_LIFETIME = timedelta(days=3)
EMAIL_TAKEN = HTTPException(409, "An account with this email already exists.")


def answer(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        confirm_email=mail.enabled() and user.email_confirmed_at is None,
    )


def limit_emails(address: str, ip: str) -> None:
    email_ip_limiter.hit(ip)
    email_address_limiter.hit(address)
    email_total_limiter.hit("all")


def link(purpose: str, token: str) -> str:
    # After the #, so the secret stays out of server logs.
    return f"{settings.allowed_origins[0]}/#{purpose}={token}"


def send_confirmation(db: Db, user: User, after: BackgroundTasks) -> None:
    """Leaves out the name: anyone could type a message there and have us send it to a stranger."""
    token = make_email_token(db, user, "confirm", CONFIRM_LIFETIME)
    text = (
        "Welcome to Archidraw. Open this link to confirm your email address:\n\n"
        f"{link('confirm', token)}\n\n"
        "It works for 3 days. If you didn't create an account, you can ignore this email."
    )
    after.add_task(mail.send, user.email, "Confirm your email", text)


@router.post("/signup", status_code=201)
def signup(body: Signup, db: Db, response: Response, ip: ClientIp, after: BackgroundTasks) -> UserOut:
    signup_limiter.hit(ip)
    today = select(func.count()).where(User.created_at > datetime.now(UTC) - timedelta(days=1))
    if db.scalar(today) >= settings.max_signups_per_day:
        raise HTTPException(429, "Too many new accounts today. Please try again tomorrow.")
    user = User(name=body.name, email=body.email, password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise EMAIL_TAKEN from None
    if mail.enabled():
        try:
            limit_emails(user.email, ip)
            send_confirmation(db, user, after)
        except HTTPException:
            pass  # The account still works, and the email can be asked for again later.
    start_session(db, user, response)
    return answer(user)


@router.post("/login")
def login(body: Login, db: Db, response: Response, ip: ClientIp) -> UserOut:
    login_ip_limiter.hit(ip)
    login_limiter.hit(body.email)
    user = db.scalar(select(User).where(User.email == body.email))
    if not check_password(user, body.password):
        raise HTTPException(401, "Wrong email or password.")
    login_limiter.clear(body.email)
    start_session(db, user, response)
    return answer(user)


@router.post("/logout", status_code=204)
def logout(db: Db, response: Response, token: SessionToken = None) -> None:
    end_session(db, token, response)


@router.post("/delete", status_code=204)
def delete_account(
    body: DeleteAccount, user: CurrentUser, db: Db, response: Response, after: BackgroundTasks
) -> None:
    """Deletes the user and everything of theirs: projects, images, links and logins."""
    login_limiter.hit(user.email)
    if not check_password(user, body.password):
        raise HTTPException(403, "Wrong password.")
    login_limiter.clear(user.email)
    # Waits for uploads in progress, so none can leave an image behind.
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
    owned = select(Project.id).where(Project.user_id == user.id)
    keys = list(db.scalars(select(StoredFile.key).where(StoredFile.project_id.in_(owned))))
    db.execute(delete(User).where(User.id == user.id))
    db.commit()
    after.add_task(discard, keys)
    end_session(db, None, response)


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    return answer(user)


@router.post("/forgot", status_code=202)
def forgot(body: Forgot, db: Db, ip: ClientIp, after: BackgroundTasks) -> None:
    """Answers the same whether or not the account exists."""
    if not mail.enabled():
        raise HTTPException(400, "Password reset isn't available yet.")
    limit_emails(body.email, ip)
    user = db.scalar(select(User).where(User.email == body.email))
    if not user:
        return
    token = make_email_token(db, user, "reset", RESET_LIFETIME)
    db.commit()
    text = (
        "Open this link to choose a new Archidraw password:\n\n"
        f"{link('reset', token)}\n\n"
        "It works once, for 30 minutes. If you didn't ask for this, ignore this email: "
        "your password hasn't changed."
    )
    after.add_task(mail.send, user.email, "Reset your password", text)


@router.post("/reset")
def reset(body: Reset, db: Db, response: Response) -> UserOut:
    user = use_email_token(db, body.token, "reset")
    user.password_hash = hash_password(body.password)
    # Opening the link proves the address is theirs.
    user.email_confirmed_at = user.email_confirmed_at or datetime.now(UTC)
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    db.execute(delete(EmailToken).where(EmailToken.user_id == user.id))
    login_limiter.clear(user.email)
    start_session(db, user, response)
    return answer(user)


@router.post("/confirm/send")
def resend_confirmation(
    body: SendConfirmation, user: CurrentUser, db: Db, ip: ClientIp, after: BackgroundTasks
) -> UserOut:
    if user.email_confirmed_at or not mail.enabled():
        return answer(user)
    limit_emails(body.email or user.email, ip)
    if body.email and body.email != user.email:
        # Links sent to the old address must not work for the new one.
        db.execute(delete(EmailToken).where(EmailToken.user_id == user.id))
        user.email = body.email
        try:
            db.flush()
        except IntegrityError:
            raise EMAIL_TAKEN from None
    send_confirmation(db, user, after)
    db.commit()
    return answer(user)


@router.post("/confirm", status_code=204)
def confirm(body: Token, db: Db) -> None:
    user = use_email_token(db, body.token, "confirm")
    user.email_confirmed_at = user.email_confirmed_at or datetime.now(UTC)
    db.commit()
