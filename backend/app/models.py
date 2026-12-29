from __future__ import annotations

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, DateTime, ForeignKey, MetaData, String, Text, false, func
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    type_annotation_map = {datetime: DateTime(timezone=True)}


class User(Base):
    __tablename__ = "users"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    # Empty for accounts made before names were asked for.
    name: Mapped[str] = mapped_column(String(120), server_default="")
    password_hash: Mapped[str]
    email_confirmed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class LoginSession(Base):
    __tablename__ = "sessions"
    # Only a hash is stored, so a leaked database can't be used to log in.
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime]


class EmailToken(Base):
    """A link sent by email. It works once, and only for its purpose."""

    __tablename__ = "email_tokens"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(16))
    expires_at: Mapped[datetime]


class Project(Base):
    """`version` covers the name and page list. Each page has a version of its own."""

    __tablename__ = "projects"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    # Empty when it isn't in one.
    folder: Mapped[str] = mapped_column(String(60), default="", server_default="")
    version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # Anyone who has it can view the project. Kept readable, so its owner can copy the link again.
    share_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    # Whether people with the link can comment.
    comments_on: Mapped[bool] = mapped_column(default=False, server_default=false())
    pages: Mapped[list[Page]] = relationship(
        order_by="Page.position", cascade="all, delete-orphan", passive_deletes=True
    )


class Page(Base):
    __tablename__ = "pages"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    position: Mapped[int]
    # 0 until the drawing is first saved.
    version: Mapped[int] = mapped_column(default=0)
    # JSON kept as text: it is only ever stored and handed back. Loaded only when asked for.
    scene: Mapped[str] = mapped_column(Text, default='{"elements": [], "view": null}', deferred=True)
    size: Mapped[int] = mapped_column(default=0)
    file_ids: Mapped[list[str]] = mapped_column(ARRAY(String(64)), default=list)


class StoredFile(Base):
    """An image. Pages of one project share it, so copying a page costs nothing."""

    __tablename__ = "files"
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    key: Mapped[str] = mapped_column(String(64), unique=True)
    mime_type: Mapped[str] = mapped_column(String(64))
    size: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Comment(Base):
    __tablename__ = "comments"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    page_id: Mapped[UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"), index=True)
    # Whatever a visitor calls themselves. Only `by_owner` says who it really is.
    name: Mapped[str] = mapped_column(String(60))
    text: Mapped[str] = mapped_column(String(1000))
    by_owner: Mapped[bool]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ErrorReport(Base):
    """Something that broke, in the app or here. Holds nothing about who it happened to."""

    __tablename__ = "error_reports"
    # Made from the message, so the same problem is one row.
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    message: Mapped[str] = mapped_column(String(500))
    details: Mapped[str] = mapped_column(Text)
    count: Mapped[int] = mapped_column(default=1)
    first_seen: Mapped[datetime] = mapped_column(server_default=func.now())
    last_seen: Mapped[datetime] = mapped_column(server_default=func.now())
