from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND = Path(__file__).parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND / ".env", extra="ignore")

    database_url: str
    cookie_secure: bool = True
    # Sites allowed to change data. In .env this is a JSON list: ["https://example.com"]
    allowed_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    storage_dir: Path = BACKEND / "data" / "files"
    session_days: int = 30
    max_file_bytes: int = 15 * 1024 * 1024
    max_page_bytes: int = 5 * 1024 * 1024
    # Pages and images together, for each user.
    max_user_bytes: int = 200 * 1024 * 1024
    max_projects: int = 200

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, url: str) -> str:
        """Hosts hand out postgres:// addresses; SQLAlchemy needs to be told the driver."""
        scheme, _, rest = url.partition("://")
        return f"postgresql+psycopg://{rest}" if scheme in ("postgres", "postgresql") else url


settings = Settings()
