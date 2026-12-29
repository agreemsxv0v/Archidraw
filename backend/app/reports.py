"""Tells whoever runs Archidraw that something broke. Each problem is emailed once, then only counted."""

import hashlib
import logging
import re
import traceback
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError

from . import mail
from .config import settings
from .db import SessionLocal
from .models import ErrorReport

log = logging.getLogger(__name__)

KEEP = timedelta(days=90)
# Anyone can send reports, so this is also the most emails they can cause.
MAX_NEW_PER_DAY = 10


def record(message: str, details: str) -> None:
    """Runs after the answer is sent, so a failure can only be logged."""
    message = message.replace("\0", "")[:500]
    details = details.replace("\0", "")[:6000]
    # Numbers and quoted parts differ each time, though the problem is the same.
    same = re.sub(r"\d+|\"[^\"]*\"|'[^']*'", "#", message)
    try:
        with SessionLocal() as db:
            now = datetime.now(UTC)
            report_id = hashlib.sha256(same.encode()).hexdigest()
            known = db.get(ErrorReport, report_id)
            if known:
                known.count = ErrorReport.count + 1
                known.last_seen = now
                db.commit()
                return
            db.execute(delete(ErrorReport).where(ErrorReport.last_seen < now - KEEP))
            today = select(func.count()).where(ErrorReport.first_seen > now - timedelta(days=1))
            if db.scalar(today) >= MAX_NEW_PER_DAY:
                db.commit()
                return
            added = db.scalar(
                insert(ErrorReport)
                .values(id=report_id, message=message, details=details, count=1)
                .on_conflict_do_nothing()
                .returning(ErrorReport.id)
            )
            db.commit()
    except SQLAlchemyError:
        log.exception("An error report could not be saved")
        return
    if added:
        text = (
            "Something broke in Archidraw. You won't get another email about this problem.\n"
            "This report may come from a visitor's browser, so don't open links in it.\n\n"
            f"{message}\n\n{details}"
        )
        mail.send(settings.mail_from or "the owner", "Something broke in Archidraw", text)


def record_exception(path: str, error: Exception) -> None:
    """Leaves out the error's own text, which can hold people's data. The server's log has it."""
    record(
        f"Server: {type(error).__name__} in {path}", "".join(traceback.format_tb(error.__traceback__))[-5000:]
    )
