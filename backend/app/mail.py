"""Sends email through Brevo's web API, as free Render servers can't use SMTP."""

import json
import logging
import urllib.request

from .config import settings

log = logging.getLogger(__name__)


def enabled() -> bool:
    return bool(settings.brevo_api_key) or not settings.render


def send(to: str, subject: str, text: str) -> None:
    """Runs after the answer is sent, so a failure can only be logged."""
    if not settings.brevo_api_key:
        # Emails hold secret links, so they are only ever printed while developing.
        if not settings.render:
            print(f"\n--- Email to {to}: {subject}\n{text}\n---", flush=True)
        return
    body = {
        "sender": {"name": "Archidraw", "email": settings.mail_from},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": text,
    }
    request = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=json.dumps(body).encode(),
        headers={"api-key": settings.brevo_api_key, "Content-Type": "application/json"},
    )
    try:
        urllib.request.urlopen(request, timeout=20).close()
    except OSError as error:
        log.error("An email could not be sent: %s", error)
