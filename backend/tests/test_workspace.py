import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import make_engine
from app.main import COOKIE, create_app
from app.models import LoginSession, User
from app.seed import DEMO_PASSWORD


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
        assert {member["id"]: member["quota"]["ai_used"] for member in data["team"]} == {1: 0, 3: 0}


def test_disabled_demo_rejects_demo_account(database_url):
    with TestClient(create_app(Settings(database_url=database_url, demo_mode=False))) as client:
        assert client.get("/api/config").json() == {"demo_mode": False}
        assert login(client, "manager").status_code == 401


def test_preview_session_works_when_browser_drops_cookies(database_url):
    with TestClient(create_app(Settings(database_url=database_url, preview_session=True))) as client:
        response = login(client, "manager")
        header = {"X-TourMate-Session": response.json()["preview_token"]}
        client.cookies.clear()
        assert client.get("/api/me", headers=header).json()["email"] == "manager@tourmate.test"
        assert client.get("/api/workspace", headers=header).status_code == 200
        assert client.post("/api/logout", headers=header).status_code == 204
        assert client.get("/api/me", headers=header).status_code == 401
    with TestClient(create_app(Settings(database_url=database_url))) as client:
        assert "preview_token" not in login(client, "manager").json()
