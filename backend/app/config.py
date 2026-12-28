from pathlib import Path

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND = Path(__file__).parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND / ".env", extra="ignore")

    database_url: str
    cookie_secure: bool = True
    # Sites allowed to change data. Links in emails lead to the first one. In .env this is a JSON list: ["https://example.com"]
    allowed_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    storage_dir: Path = BACKEND / "data" / "files"
    session_days: int = 30
    max_file_bytes: int = 15 * 1024 * 1024
    max_page_bytes: int = 5 * 1024 * 1024
    # Pages and images together, for each user.
    max_user_bytes: int = 200 * 1024 * 1024
    max_projects: int = 200
    # All images of all users. Just under Cloudflare R2's free 10 GB, beyond which it charges.
    max_total_file_bytes: int = 9 * 1000**3
    max_signups_per_day: int = 100

    # S3-compatible storage for images. Without it they go in storage_dir.
    s3_endpoint: str = ""
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""

    # For password reset and confirmation emails. MAIL_FROM must be a sender verified in Brevo.
    brevo_api_key: str = ""
    mail_from: str = ""

    # Shared with the website's proxy. Once set, requests that skip the proxy are refused.
    proxy_secret: str = ""
    # Render sets this on its servers.
    render: bool = False

    @model_validator(mode="after")
    def complete(self):
        s3 = [self.s3_endpoint, self.s3_bucket, self.s3_access_key_id, self.s3_secret_access_key]
        if any(s3) and not all(s3):
            raise ValueError("Set all four S3_ settings, or none of them")
        if bool(self.brevo_api_key) != bool(self.mail_from):
            raise ValueError("Set both BREVO_API_KEY and MAIL_FROM, or neither")
        if self.render and not all(s3):
            raise ValueError("Render deletes local files, so the S3_ settings are needed")
        if self.render and not self.proxy_secret:
            raise ValueError("PROXY_SECRET is needed online")
        return self

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, url: str) -> str:
        """Hosts hand out postgres:// addresses; SQLAlchemy needs to be told the driver."""
        scheme, _, rest = url.partition("://")
        return f"postgresql+psycopg://{rest}" if scheme in ("postgres", "postgresql") else url


settings = Settings()
