"""Where image bytes live: a folder while developing, S3-compatible storage online."""

import logging
from pathlib import Path

from .config import settings

log = logging.getLogger(__name__)


class LocalStorage:
    def __init__(self, folder: Path):
        self.folder = folder

    def put(self, key: str, data: bytes) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        (self.folder / key).write_bytes(data)

    def get(self, key: str) -> bytes | None:
        try:
            return (self.folder / key).read_bytes()
        except FileNotFoundError:
            return None

    def delete(self, key: str) -> None:
        (self.folder / key).unlink(missing_ok=True)


class S3Storage:
    """Works with Cloudflare R2 and anything else that speaks S3."""

    def __init__(self, endpoint: str, bucket: str, key_id: str, secret: str):
        import boto3
        from botocore.config import Config

        self.bucket = bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=key_id,
            aws_secret_access_key=secret,
            region_name="auto",
            config=Config(
                connect_timeout=10,
                read_timeout=30,
                retries={"max_attempts": 3, "mode": "standard"},
                # Not every S3-compatible service knows Amazon's newer checksums.
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def put(self, key: str, data: bytes) -> None:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data)

    def get(self, key: str) -> bytes | None:
        try:
            return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.client.exceptions.NoSuchKey:
            return None

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)


storage = (
    S3Storage(
        settings.s3_endpoint, settings.s3_bucket, settings.s3_access_key_id, settings.s3_secret_access_key
    )
    if settings.s3_endpoint
    else LocalStorage(settings.storage_dir)
)


def discard(keys: list[str]) -> None:
    """Deletes images nothing refers to any more. A failure only wastes space, so it isn't passed on."""
    for key in keys:
        try:
            storage.delete(key)
        except Exception:
            log.exception("Could not delete stored image %s", key)
