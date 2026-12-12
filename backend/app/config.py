import os
from dataclasses import dataclass


def env_flag(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).lower() in {"1", "true", "yes"}


@dataclass(frozen=True)
class Settings:
    database_url: str = "sqlite:///./tourmate.sqlite3"
    demo_mode: bool = True
    seed_conversations: bool = True
    cookie_secure: bool = False
    preview_session: bool = False
    openai_api_key: str = ""
    openai_model: str = "gpt-4.1-mini"

    @classmethod
    def from_env(cls):
        return cls(
            database_url=os.getenv("DATABASE_URL", cls.database_url),
            demo_mode=env_flag("TOURMATE_DEMO_MODE", default=True),
            seed_conversations=env_flag("TOURMATE_SEED_CONVERSATIONS", default=True),
            cookie_secure=env_flag("TOURMATE_COOKIE_SECURE"),
            preview_session=env_flag("TOURMATE_PREVIEW_SESSION"),
            openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
            openai_model=os.getenv("OPENAI_MODEL", cls.openai_model).strip() or cls.openai_model,
        )
