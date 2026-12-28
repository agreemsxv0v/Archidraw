"""What only matters once the app is online."""

import boto3
import pytest
from moto.server import ThreadedMotoServer
from pydantic import ValidationError

from app.config import Settings, settings
from app.storage import S3Storage

from .conftest import PASSWORD
from .test_projects import project, upload  # noqa: F401

S3 = {"s3_endpoint": "http://s3", "s3_bucket": "b", "s3_access_key_id": "k", "s3_secret_access_key": "s"}


def signup(client, n, **headers):
    body = {"name": "Someone", "email": f"user{n}@example.com", "password": PASSWORD}
    return client.post("/api/auth/signup", json=body, headers=headers).status_code


def test_s3_storage():
    server = ThreadedMotoServer(ip_address="127.0.0.1", port=0)
    server.start()
    try:
        host, port = server.get_host_and_port()
        url = f"http://{host}:{port}"
        boto3.client(
            "s3", endpoint_url=url, region_name="us-east-1", aws_access_key_id="k", aws_secret_access_key="s"
        ).create_bucket(Bucket="images")
        s3 = S3Storage(url, "images", "k", "s")
        s3.put("a", b"\x00\xffdata")
        assert s3.get("a") == b"\x00\xffdata"
        s3.delete("a")
        s3.delete("a")
        assert s3.get("a") is None
    finally:
        server.stop()


def test_incomplete_settings_stop_the_server():
    def make(**extra):
        return Settings(_env_file=None, database_url="postgresql://u:p@h/d", **extra)

    make()
    make(render=True, proxy_secret="x", **S3)
    for bad in (
        {"brevo_api_key": "k"},
        {"s3_bucket": "b"},
        {"render": True, "proxy_secret": "x"},
        {"render": True, **S3},
    ):
        with pytest.raises(ValidationError):
            make(**bad)


def test_requests_must_come_through_the_proxy(browser, monkeypatch):
    monkeypatch.setattr(settings, "proxy_secret", "hush")
    client = browser()
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/health/db").status_code == 403
    assert client.get("/api/health/db", headers={"X-Proxy-Secret": "wrong"}).status_code == 403
    assert client.get("/api/health/db", headers={"X-Proxy-Secret": "hush"}).status_code == 200


def test_signups_are_limited_per_visitor(browser, monkeypatch):
    monkeypatch.setattr(settings, "proxy_secret", "hush")
    client = browser()
    secret = {"X-Proxy-Secret": "hush"}
    # Addresses in one IPv6 block are the same visitor.
    codes = [signup(client, n, **secret, **{"X-Client-IP": f"2001:db8::{n + 1:x}"}) for n in range(11)]
    assert codes == [201] * 10 + [429]
    assert signup(client, 12, **secret, **{"X-Client-IP": "203.0.113.9"}) == 201


def test_visitors_are_told_apart_behind_vercel(browser, monkeypatch):
    monkeypatch.setattr(settings, "proxy_secret", "hush")
    client = browser()
    secret = {"X-Proxy-Secret": "hush"}
    # The servers after the visitor's address can change from one request to the next.
    codes = [signup(client, n, **secret, **{"X-Forwarded-For": f"203.0.113.7, 10.0.0.{n}"}) for n in range(11)]
    assert codes == [201] * 10 + [429]
    assert signup(client, 12, **secret, **{"X-Forwarded-For": "203.0.113.8, 10.0.0.1"}) == 201


def test_signups_are_limited_per_day(browser, monkeypatch):
    monkeypatch.setattr(settings, "max_signups_per_day", 2)
    assert [signup(browser(), n) for n in range(3)] == [201, 201, 429]


def test_total_image_storage_is_limited(ann, project, monkeypatch):  # noqa: F811
    monkeypatch.setattr(settings, "max_total_file_bytes", 5)
    assert upload(ann, project[0], "f").status_code == 413
