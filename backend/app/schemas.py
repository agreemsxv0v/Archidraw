from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    field_validator,
)


def _no_nul(text: str) -> str:
    if "\0" in text:
        raise ValueError("Names can't contain null characters")
    return text


Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120), AfterValidator(_no_nul)
]
Folder = Annotated[str, StringConstraints(strip_whitespace=True, max_length=60), AfterValidator(_no_nul)]
Email = Annotated[EmailStr, AfterValidator(str.lower)]


class Login(BaseModel):
    email: Email
    password: str = Field(max_length=200)


class Signup(Login):
    name: Name
    password: str = Field(min_length=10, max_length=200)


class Forgot(BaseModel):
    email: Email


class SendConfirmation(BaseModel):
    """`email` replaces a mistyped address."""

    email: Email | None = None


class DeleteAccount(BaseModel):
    password: str = Field(max_length=200)


class Token(BaseModel):
    token: str = Field(max_length=100)


class Reset(Token):
    password: str = Field(min_length=10, max_length=200)


class CommentIn(BaseModel):
    page_id: UUID
    text: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=1000),
        AfterValidator(_no_nul),
    ]


class VisitorCommentIn(CommentIn):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60), AfterValidator(_no_nul)
    ]


class ErrorIn(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    details: str = Field(max_length=6000)


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(Out):
    id: UUID
    email: str
    name: str
    # Whether to ask for the email address to be confirmed.
    confirm_email: bool


class PageIn(BaseModel):
    id: UUID
    name: Name


class PageOut(Out):
    id: UUID
    name: str
    version: int


class ProjectIn(BaseModel):
    """`base_version` is the version being replaced, or 0 for a new project."""

    base_version: int = Field(ge=0)
    name: Name
    # Left as it was when missing: apps opened before folders existed don't send it.
    folder: Folder | None = None
    pages: list[PageIn] = Field(min_length=1, max_length=500)

    @field_validator("pages")
    @classmethod
    def unique(cls, pages: list[PageIn]) -> list[PageIn]:
        if len({p.id for p in pages}) != len(pages):
            raise ValueError("Page ids must be different")
        return pages


class ProjectOut(Out):
    id: UUID
    name: str
    folder: str
    version: int
    created_at: datetime
    updated_at: datetime
    pages: list[PageOut]
    # How many there are, so the app can tell when there are new ones. Only filled in when listing.
    comments: int = 0


class ShareIn(BaseModel):
    """Left as it was when missing."""

    comments: bool | None = None


class ShareOut(BaseModel):
    # Empty when the project isn't shared.
    share_id: str | None
    comments: bool


class SharedProjectOut(Out):
    """What visitors see. Says nothing about the owner."""

    name: str
    pages: list[PageOut]
    comments: bool = Field(validation_alias="comments_on")


class SceneIn(BaseModel):
    base_version: int = Field(ge=0)
    elements: list[dict[str, Any]]
    view: dict[str, Any] | None = None


class SceneSaved(BaseModel):
    version: int
    # Images the drawing uses that haven't been uploaded.
    missing_files: list[str]


class CommentOut(Out):
    id: UUID
    page_id: UUID
    name: str
    text: str
    by_owner: bool
    created_at: datetime
