import os
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.config import Settings
from app.db import make_engine
from app.main import create_app
from app.seed import seed_demo
from fake_ai import MockAIProvider


@pytest.fixture
def empty_database(tmp_path):
    postgres_url = os.getenv("TOURMATE_TEST_POSTGRES_URL")
    if not postgres_url:
        yield f"sqlite:///{tmp_path / 'test.sqlite3'}"
        return

    # Never run the test migrations or seed in the application's schema.
    engine = make_engine(postgres_url)
    schema = "tourmate_test_" + uuid4().hex
    with engine.begin() as connection:
        connection.execute(CreateSchema(schema))
    try:
        url = engine.url.update_query_dict({"options": f"-csearch_path={schema}"})
        yield url.render_as_string(hide_password=False)
    finally:
        with engine.begin() as connection:
            connection.execute(DropSchema(schema, cascade=True))
        engine.dispose()


@pytest.fixture
def database_url(empty_database):
    url = empty_database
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
