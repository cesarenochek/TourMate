import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import make_engine
from app.main import COOKIE, create_app
from app.models import Agency, LoginSession, User
from app.seed import DEMO_PASSWORD, DEMO_USERS, seed_demo


DEMO_EMAILS = {user_id: email for user_id, _, _, email, _, _ in DEMO_USERS}


def login(client, user_id):
    return client.post("/api/login", json={"email": DEMO_EMAILS[user_id], "password": DEMO_PASSWORD})


def test_authentication_and_revocation(client, database_url):
    assert client.get("/api/workspace").status_code == 401
    assert client.post("/api/login", json={"email": DEMO_EMAILS[1], "password": "no"}).status_code == 401
    assert client.post("/api/login", json={"email": "unknown@tourmate.test", "password": "no"}).status_code == 401
    response = login(client, 1)
    assert response.status_code == 200
    assert "HttpOnly" in response.headers["Set-Cookie"]
    profile = client.get("/api/me").json()
    assert profile["role"] == "manager"
    assert profile["is_demo"]
    token = client.cookies.get(COOKIE)
    engine = make_engine(database_url)
    with Session(engine) as session:
        assert session.get(LoginSession, token) is None
        assert session.scalar(select(User).where(User.email == DEMO_EMAILS[1])).password_hash.startswith("$argon2id$")
    engine.dispose()
    assert client.post("/api/logout").status_code == 204
    assert client.get("/api/me", headers={"Cookie": f"{COOKIE}={token}"}).status_code == 401


@pytest.mark.parametrize(("user_id", "ids", "staff"), [
    (1, {101, 102, 103, 104, 105, 106}, set()),
    (2, {101, 102, 103, 104, 105, 106, 107}, {1, 3}),
    (3, {107}, set()),
    (4, {108}, set()),
])
def test_agency_and_role_isolation(client, user_id, ids, staff):
    assert login(client, user_id).status_code == 200
    response = client.get("/api/workspace")
    assert response.headers["Cache-Control"] == "no-store"
    data = response.json()
    assert {item["id"] for item in data["conversations"]} == ids
    assert {member["id"] for member in data["team"]} == staff
    assert bool(data["proposals"]) == (user_id in {1, 2})
    assert bool(data["tours"]) == (user_id != 3)
    if staff:
        assert {member["id"]: member["quota"]["ai_used"] for member in data["team"]} == {1: 0, 3: 0}


def test_disabled_demo_rejects_demo_account(database_url):
    with TestClient(create_app(Settings(database_url=database_url, demo_mode=False))) as client:
        assert client.get("/api/config").json() == {"demo_mode": False}
        assert login(client, 1).status_code == 401


def test_preview_session_works_when_browser_drops_cookies(database_url):
    with TestClient(create_app(Settings(database_url=database_url, preview_session=True))) as client:
        response = login(client, 1)
        header = {"X-TourMate-Session": response.json()["preview_token"]}
        client.cookies.clear()
        assert client.get("/api/me", headers=header).json()["email"] == DEMO_EMAILS[1]
        assert client.get("/api/workspace", headers=header).status_code == 200
        assert client.post("/api/logout", headers=header).status_code == 204
        assert client.get("/api/me", headers=header).status_code == 401
    with TestClient(create_app(Settings(database_url=database_url))) as client:
        assert "preview_token" not in login(client, 1).json()


def test_seed_updates_existing_demo_identities_without_resetting_password(database_url):
    engine = make_engine(database_url)
    with Session(engine) as session:
        manager = session.get(User, 1)
        manager.name = "Старое имя"
        manager.email = "old-manager@tourmate.test"
        old_hash = manager.password_hash
        staff = session.get(User, 3)
        staff.is_demo = False
        staff.email = "private@example.test"
        agency = session.get(Agency, 1)
        agency.name = "Атлас Тревел"
        agency.email = "hello@atlas.test"
        session.commit()

        seed_demo(session)
        assert manager.name == DEMO_USERS[0][2]
        assert manager.email == DEMO_EMAILS[1]
        assert manager.password_hash == old_hash
        assert staff.email == "private@example.test"
        assert agency.email == "hello@hse.travel"
    engine.dispose()
