from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import make_engine
from app.main import create_app
from app.seed import seed_demo
from fake_ai import MockAIProvider


@pytest.fixture
def database_url(tmp_path):
    url = f"sqlite:///{tmp_path / 'test.sqlite3'}"
    with pytest.MonkeyPatch.context() as environment:
        environment.setenv("DATABASE_URL", url)
        config = Config(str(Path(__file__).parents[1] / "alembic.ini"))
        command.upgrade(config, "head")
        command.check(config)
    engine = make_engine(url)
    with Session(engine) as session:
        seed_demo(session)
    engine.dispose()
    return url


@pytest.fixture
def client(database_url):
    with TestClient(create_app(Settings(database_url=database_url), provider=MockAIProvider())) as test_client:
        yield test_client
