"""Where image bytes live. Going online, swap this for S3-compatible storage with the same methods."""

from pathlib import Path

from .config import settings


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

    def delete(self, keys: list[str]) -> None:
        for key in keys:
            (self.folder / key).unlink(missing_ok=True)


storage = LocalStorage(settings.storage_dir)
