import os
from dataclasses import dataclass


def env_flag(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).lower() in {"1", "true", "yes"}


@dataclass(frozen=True)
class Settings:
    database_url: str = "sqlite:///./tourmate.sqlite3"
    demo_mode: bool = True
    cookie_secure: bool = False

    @classmethod
    def from_env(cls):
        return cls(
            database_url=os.getenv("DATABASE_URL", cls.database_url),
            demo_mode=env_flag("TOURMATE_DEMO_MODE", default=True),
            cookie_secure=env_flag("TOURMATE_COOKIE_SECURE"),
        )
