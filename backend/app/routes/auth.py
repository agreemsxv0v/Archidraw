from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from ..db import Db
from ..models import User
from ..schemas import Login, Signup, UserOut
from ..security import (
    CurrentUser,
    SessionToken,
    check_password,
    end_session,
    hash_password,
    login_limiter,
    start_session,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", status_code=201)
def signup(body: Signup, db: Db, response: Response) -> UserOut:
    user = User(email=body.email, password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, "An account with this email already exists.") from None
    start_session(db, user, response)
    return UserOut.model_validate(user)


@router.post("/login")
def login(body: Login, db: Db, response: Response) -> UserOut:
    login_limiter.hit(body.email)
    user = db.scalar(select(User).where(User.email == body.email))
    if not check_password(user, body.password):
        raise HTTPException(401, "Wrong email or password.")
    login_limiter.clear(body.email)
    start_session(db, user, response)
    return UserOut.model_validate(user)


@router.post("/logout", status_code=204)
def logout(db: Db, response: Response, token: SessionToken = None) -> None:
    end_session(db, token, response)


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)
