"""Projects, their pages and their images.

Every change names the version it is based on. If someone else saved in between, the
answer is 409 and nothing is overwritten.
"""

import json
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Request, Response
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..config import settings
from ..db import Db
from ..models import Comment, Page, Project, StoredFile, User
from ..schemas import ProjectIn, ProjectOut, SceneIn, SceneSaved, SharedProjectOut, ShareIn, ShareOut
from ..security import CurrentUser, current_user
from ..storage import discard, storage

router = APIRouter(prefix="/api/projects", tags=["projects"])
# For anyone with the link, logged in or not. Read only.
shared = APIRouter(prefix="/api/shared", tags=["shared"])

IMAGE_TYPES = {
    "image/png", "image/jpeg", "image/svg+xml", "image/webp", "image/gif", "image/bmp", "image/avif",
    "image/x-icon", "image/jfif",
}  # fmt: skip
FILE_ID = r"^[A-Za-z0-9_-]{1,64}$"
FileId = Annotated[str, Path(pattern=FILE_ID)]
# Uploads arrive before the page that uses them, so unused images are kept for a while.
UNUSED_FILE_AGE = timedelta(days=1)

CONFLICT = HTTPException(409, "This was changed somewhere else since you last loaded it.")
NOT_FOUND = HTTPException(404, "Not found.")


def own_project(db: Session, user: User, project_id: UUID, lock: bool = False) -> Project:
    query = select(Project).where(Project.id == project_id, Project.user_id == user.id)
    project = db.scalar(query.with_for_update() if lock else query)
    if not project:
        raise NOT_FOUND
    return project


def shared_project(share_id: str, db: Db) -> Project:
    project = db.scalar(select(Project).where(Project.share_id == share_id))
    if not project:
        raise HTTPException(404, "This link doesn't work any more. Ask its owner for a new one.")
    return project


SharedProject = Annotated[Project, Depends(shared_project)]


def lock_user(db: Session, user: User) -> None:
    """Makes one user's limit checks take turns, so parallel requests can't get past them."""
    db.execute(select(User.id).where(User.id == user.id).with_for_update())


def check_space(db: Session, user: User, extra: int) -> None:
    owned = select(Project.id).where(Project.user_id == user.id)
    used = sum(
        db.scalar(select(func.coalesce(func.sum(table.size), 0)).where(table.project_id.in_(owned)))
        for table in (Page, StoredFile)
    )
    if used + extra > settings.max_user_bytes:
        raise HTTPException(413, "Your cloud storage is full. Delete projects you no longer need.")


def drop_unused_files(db: Session, project_id: UUID) -> list[str]:
    """Returns storage keys to delete once the change is committed."""
    used = select(func.unnest(Page.file_ids)).where(Page.project_id == project_id)
    return list(
        db.scalars(
            delete(StoredFile)
            .where(
                StoredFile.project_id == project_id,
                StoredFile.created_at < datetime.now(UTC) - UNUSED_FILE_AGE,
                StoredFile.id.not_in(used),
            )
            .returning(StoredFile.key)
        )
    )


@router.get("")
def list_projects(user: CurrentUser, db: Db) -> list[ProjectOut]:
    projects = db.scalars(
        select(Project)
        .where(Project.user_id == user.id)
        .order_by(Project.updated_at.desc())
        .options(selectinload(Project.pages))
    )
    counts = db.execute(
        select(Comment.project_id, func.count())
        .join(Project, Project.id == Comment.project_id)
        .where(Project.user_id == user.id)
        .group_by(Comment.project_id)
    )
    comments = {project_id: count for project_id, count in counts}
    found = [ProjectOut.model_validate(p) for p in projects]
    return [p.model_copy(update={"comments": comments.get(p.id, 0)}) for p in found]


@router.get("/{project_id}")
def get_project(project_id: UUID, user: CurrentUser, db: Db) -> ProjectOut:
    return ProjectOut.model_validate(own_project(db, user, project_id))


@router.put("/{project_id}")
def save_project(
    project_id: UUID, body: ProjectIn, user: CurrentUser, db: Db, after: BackgroundTasks
) -> ProjectOut:
    """Creates a project, or replaces its name and page list. Pages left out are deleted."""
    if body.base_version == 0:
        lock_user(db, user)
        count = db.scalar(select(func.count()).select_from(Project).where(Project.user_id == user.id))
        if count >= settings.max_projects:
            raise HTTPException(413, f"You can have up to {settings.max_projects} projects.")
        project = Project(id=project_id, user_id=user.id, name=body.name, version=1)
        db.add(project)
        existing = {}
    else:
        project = own_project(db, user, project_id, lock=True)
        if project.version != body.base_version:
            raise CONFLICT
        project.version += 1
        project.name = body.name
        project.updated_at = datetime.now(UTC)
        existing = {page.id: page for page in project.pages}

    if body.folder is not None:
        project.folder = body.folder

    pages = []
    for position, wanted in enumerate(body.pages):
        page = existing.get(wanted.id) or Page(id=wanted.id)
        page.name = wanted.name
        page.position = position
        pages.append(page)
    project.pages = pages
    try:
        db.flush()
    except IntegrityError:  # The project or page id is already taken.
        raise CONFLICT from None
    unused = drop_unused_files(db, project_id)
    db.commit()
    after.add_task(discard, unused)
    return ProjectOut.model_validate(project)


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: UUID, user: CurrentUser, db: Db, after: BackgroundTasks) -> None:
    project = own_project(db, user, project_id, lock=True)
    keys = list(db.scalars(select(StoredFile.key).where(StoredFile.project_id == project_id)))
    db.delete(project)
    db.commit()
    after.add_task(discard, keys)


@router.get("/{project_id}/share")
def get_share(project_id: UUID, user: CurrentUser, db: Db) -> ShareOut:
    project = own_project(db, user, project_id)
    return ShareOut(share_id=project.share_id, comments=project.comments_on)


@router.put("/{project_id}/share")
def share_project(project_id: UUID, user: CurrentUser, db: Db, body: ShareIn | None = None) -> ShareOut:
    """Sharing again gives the same link."""
    project = own_project(db, user, project_id, lock=True)
    project.share_id = project.share_id or secrets.token_urlsafe(24)
    if body and body.comments is not None:
        project.comments_on = body.comments
    db.commit()
    return ShareOut(share_id=project.share_id, comments=project.comments_on)


@router.delete("/{project_id}/share", status_code=204)
def unshare_project(project_id: UUID, user: CurrentUser, db: Db) -> None:
    """The old link never works again: sharing later makes a new one."""
    own_project(db, user, project_id, lock=True).share_id = None
    db.commit()


@router.get("/{project_id}/pages/{page_id}")
def get_page(project_id: UUID, page_id: UUID, user: CurrentUser, db: Db) -> Response:
    own_project(db, user, project_id)
    return page_response(db, project_id, page_id)


@shared.get("/{share_id}")
def get_shared_project(project: SharedProject) -> SharedProjectOut:
    return SharedProjectOut.model_validate(project)


@shared.get("/{share_id}/pages/{page_id}")
def get_shared_page(project: SharedProject, page_id: UUID, db: Db) -> Response:
    return page_response(db, project.id, page_id)


@shared.get("/{share_id}/files/{file_id}")
def get_shared_file(project: SharedProject, file_id: FileId, db: Db) -> Response:
    # Not kept for long, as sharing can be stopped.
    return file_response(db, project.id, file_id, "private, max-age=600")


def page_response(db: Session, project_id: UUID, page_id: UUID) -> Response:
    row = db.execute(
        select(Page.version, Page.scene).where(Page.id == page_id, Page.project_id == project_id)
    ).first()
    if not row:
        raise NOT_FOUND
    return Response(f'{{"version": {row.version}, "scene": {row.scene}}}', media_type="application/json")


@router.put("/{project_id}/pages/{page_id}")
def save_page(
    project_id: UUID, page_id: UUID, body: SceneIn, user: CurrentUser, db: Db, after: BackgroundTasks
) -> SceneSaved:
    try:
        scene = json.dumps({"elements": body.elements, "view": body.view}, allow_nan=False)
    except ValueError:
        raise HTTPException(422, "The drawing contains numbers that can't be stored.") from None
    if len(scene) > settings.max_page_bytes:
        raise HTTPException(413, "This page is too large to save.")
    file_ids = {
        el["fileId"]
        for el in body.elements
        if el.get("type") == "image"
        and not el.get("isDeleted")
        and isinstance(el.get("fileId"), str)
        and re.fullmatch(FILE_ID, el["fileId"])
    }

    lock_user(db, user)
    project = own_project(db, user, project_id, lock=True)
    page = db.scalar(select(Page).where(Page.id == page_id, Page.project_id == project_id))
    if not page:
        raise NOT_FOUND
    if page.version != body.base_version:
        raise CONFLICT
    if len(scene) > page.size:
        check_space(db, user, len(scene) - page.size)
    page.version += 1
    page.scene = scene
    page.size = len(scene)
    page.file_ids = sorted(file_ids)
    project.updated_at = datetime.now(UTC)
    db.flush()
    unused = drop_unused_files(db, project_id)
    stored = set(db.scalars(select(StoredFile.id).where(StoredFile.project_id == project_id)))
    db.commit()
    after.add_task(discard, unused)
    return SceneSaved(version=page.version, missing_files=sorted(file_ids - stored))


async def image_body(request: Request, _: Annotated[User, Depends(current_user)]) -> bytes:
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > settings.max_file_bytes:
            raise HTTPException(413, "This image is too large.")
    if not data:
        raise HTTPException(422, "The image is empty.")
    return bytes(data)


@router.put("/{project_id}/files/{file_id}", status_code=204)
def save_file(
    project_id: UUID,
    file_id: FileId,
    request: Request,
    user: CurrentUser,
    db: Db,
    data: Annotated[bytes, Depends(image_body)],
) -> None:
    """Images never change once stored, so sending one again does nothing."""
    mime_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if mime_type not in IMAGE_TYPES:
        raise HTTPException(415, "Only images can be uploaded.")
    lock_user(db, user)
    own_project(db, user, project_id, lock=True)
    if db.get(StoredFile, (project_id, file_id)):
        return
    check_space(db, user, len(data))
    stored = db.scalar(select(func.coalesce(func.sum(StoredFile.size), 0)))
    if stored + len(data) > settings.max_total_file_bytes:
        raise HTTPException(413, "Archidraw's image storage is full. Your images are still in this browser.")
    key = uuid4().hex
    storage.put(key, data)
    try:
        db.add(StoredFile(project_id=project_id, id=file_id, key=key, mime_type=mime_type, size=len(data)))
        db.commit()
    except Exception:
        discard([key])
        raise


@router.get("/{project_id}/files/{file_id}")
def get_file(project_id: UUID, file_id: FileId, user: CurrentUser, db: Db) -> Response:
    own_project(db, user, project_id)
    return file_response(db, project_id, file_id, "private, max-age=31536000, immutable")


def file_response(db: Session, project_id: UUID, file_id: str, cache: str) -> Response:
    file = db.get(StoredFile, (project_id, file_id))
    data = file and storage.get(file.key)
    if not file or data is None:
        raise NOT_FOUND
    # An SVG can hold scripts, so make sure one opened on its own can't run them on our site.
    return Response(
        data,
        media_type=file.mime_type,
        headers={
            "Content-Disposition": "attachment",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": cache,
        },
    )
