from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import make_engine
from app.main import COOKIE, create_app
from app.models import LoginSession, User
from app.seed import DEMO_PASSWORD, seed_demo


@pytest.fixture(scope="module")
def database_url(tmp_path_factory):
    url = f"sqlite:///{tmp_path_factory.mktemp('data') / 'test.sqlite3'}"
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
    with TestClient(create_app(Settings(database_url=database_url))) as test_client:
        yield test_client


def login(client, username):
    return client.post("/api/login", json={"email": f"{username}@tourmate.test", "password": DEMO_PASSWORD})


def test_authentication_and_revocation(client, database_url):
    assert client.get("/api/workspace").status_code == 401
    assert client.post("/api/login", json={"email": "manager@tourmate.test", "password": "no"}).status_code == 401
    assert client.post("/api/login", json={"email": "unknown@tourmate.test", "password": "no"}).status_code == 401
    response = login(client, "manager")
    assert response.status_code == 200
    assert "HttpOnly" in response.headers["Set-Cookie"]
    assert client.get("/api/me").json()["role"] == "manager"
    token = client.cookies.get(COOKIE)
    engine = make_engine(database_url)
    with Session(engine) as session:
        assert session.get(LoginSession, token) is None
        assert session.scalar(select(User).where(User.email == "manager@tourmate.test")).password_hash.startswith("$argon2id$")
    engine.dispose()
    assert client.post("/api/logout").status_code == 204
    assert client.get("/api/me", headers={"Cookie": f"{COOKIE}={token}"}).status_code == 401


@pytest.mark.parametrize(("username", "ids", "staff"), [
    ("manager", {101, 102, 103, 104, 105, 106}, set()),
    ("admin", {101, 102, 103, 104, 105, 106, 107}, {1, 3}),
    ("ilya", {107}, set()),
    ("olga", {108}, set()),
])
def test_agency_and_role_isolation(client, username, ids, staff):
    assert login(client, username).status_code == 200
    response = client.get("/api/workspace")
    assert response.headers["Cache-Control"] == "no-store"
    data = response.json()
    assert {item["id"] for item in data["conversations"]} == ids
    assert {member["id"] for member in data["team"]} == staff
    assert bool(data["proposals"]) == (username in {"manager", "admin"})
    assert bool(data["tours"]) == (username != "ilya")
    if staff:
        assert {member["id"]: member["quota"]["ai_used"] for member in data["team"]} == {1: 32, 3: 17}


def test_disabled_demo_rejects_demo_account(database_url):
    with TestClient(create_app(Settings(database_url=database_url, demo_mode=False))) as client:
        assert client.get("/api/config").json() == {"demo_mode": False}
        assert login(client, "manager").status_code == 401
