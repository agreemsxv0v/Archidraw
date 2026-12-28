import io
import json

from app import mail
from app.config import settings


def test_brevo_request(monkeypatch):
    sent = []
    monkeypatch.setattr(settings, "brevo_api_key", "key")
    monkeypatch.setattr(settings, "mail_from", "hi@example.com")
    monkeypatch.setattr(
        mail.urllib.request, "urlopen", lambda request, timeout: sent.append(request) or io.BytesIO()
    )
    mail.send("ann@example.com", "Hello", "Text")
    assert sent[0].get_header("Api-key") == "key"
    body = json.loads(sent[0].data)
    assert body["sender"]["email"] == "hi@example.com"
    assert (body["to"], body["textContent"]) == ([{"email": "ann@example.com"}], "Text")


def test_failed_email_is_logged_without_its_link(monkeypatch, caplog):
    def fail(request, timeout):
        raise OSError("down")

    monkeypatch.setattr(settings, "brevo_api_key", "key")
    monkeypatch.setattr(mail.urllib.request, "urlopen", fail)
    mail.send("ann@example.com", "Hello", "secret-link")
    assert "could not be sent" in caplog.text
    assert "secret-link" not in caplog.text


def test_links_are_never_printed_online(monkeypatch, capsys):
    monkeypatch.setattr(settings, "render", True)
    mail.send("ann@example.com", "Hello", "secret-link")
    assert capsys.readouterr().out == ""
