"""Comments on shared projects. Visitors need the link; the owner sees and removes them from the project."""

from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import Db
from ..models import Comment, Page, Project
from ..schemas import CommentIn, CommentOut, VisitorCommentIn
from ..security import ClientIp, CurrentUser, comment_limiter
from .projects import NOT_FOUND, SharedProject, own_project

router = APIRouter(prefix="/api", tags=["comments"])

MAX_COMMENTS = 500


def list_of(db: Session, project: Project) -> list[CommentOut]:
    found = db.scalars(
        select(Comment).where(Comment.project_id == project.id).order_by(Comment.created_at, Comment.id)
    )
    return [CommentOut.model_validate(c) for c in found]


def add(db: Session, project: Project, body: CommentIn, name: str, by_owner: bool) -> CommentOut:
    # Counted one at a time, so parallel requests can't get past the limit.
    db.execute(select(Project.id).where(Project.id == project.id).with_for_update())
    if not db.scalar(select(Page.id).where(Page.id == body.page_id, Page.project_id == project.id)):
        raise NOT_FOUND
    count = db.scalar(select(func.count()).select_from(Comment).where(Comment.project_id == project.id))
    if count >= MAX_COMMENTS:
        raise HTTPException(413, "This project has too many comments. Its owner can delete old ones.")
    comment = Comment(
        project_id=project.id, page_id=body.page_id, name=name, text=body.text, by_owner=by_owner
    )
    db.add(comment)
    db.commit()
    return CommentOut.model_validate(comment)


def commentable(project: SharedProject) -> Project:
    if not project.comments_on:
        raise HTTPException(403, "Comments are turned off for this project.")
    return project


@router.get("/shared/{share_id}/comments")
def shared_comments(project: SharedProject, db: Db) -> list[CommentOut]:
    return list_of(db, commentable(project))


@router.post("/shared/{share_id}/comments", status_code=201)
def comment_as_visitor(project: SharedProject, body: VisitorCommentIn, db: Db, ip: ClientIp) -> CommentOut:
    commentable(project)
    comment_limiter.hit(ip)
    return add(db, project, body, body.name, by_owner=False)


@router.get("/projects/{project_id}/comments")
def own_comments(project_id: UUID, user: CurrentUser, db: Db) -> list[CommentOut]:
    return list_of(db, own_project(db, user, project_id))


@router.post("/projects/{project_id}/comments", status_code=201)
def comment_as_owner(project_id: UUID, body: CommentIn, user: CurrentUser, db: Db) -> CommentOut:
    return add(db, own_project(db, user, project_id), body, (user.name or "Owner")[:60], by_owner=True)


@router.delete("/projects/{project_id}/comments/{comment_id}", status_code=204)
def delete_comment(project_id: UUID, comment_id: UUID, user: CurrentUser, db: Db) -> None:
    project = own_project(db, user, project_id)
    comment = db.get(Comment, comment_id)
    if not comment or comment.project_id != project.id:
        raise NOT_FOUND
    db.delete(comment)
    db.commit()
