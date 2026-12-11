from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import make_engine
from app.main import COOKIE, create_app
from app.models import Agency, LoginSession, User
from app.seed import DEMO_EMAIL, DEMO_PASSWORD, seed_demo


def login(client):
    return client.post("/api/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD})


def test_authentication_and_revocation(client, database_url):
    assert client.get("/api/workspace").status_code == 401
    assert client.post("/api/login", json={"email": DEMO_EMAIL, "password": "no"}).status_code == 401
    assert client.post("/api/login", json={"email": "unknown@tourmate.test", "password": "no"}).status_code == 401
    response = login(client)
    assert response.status_code == 200
    assert "HttpOnly" in response.headers["Set-Cookie"]
    profile = client.get("/api/me").json()
    assert profile["role"] == "manager"
    assert profile["is_demo"]
    token = client.cookies.get(COOKIE)
    engine = make_engine(database_url)
    with Session(engine) as session:
        assert session.get(LoginSession, token) is None
        assert session.scalar(select(User).where(User.email == DEMO_EMAIL)).password_hash.startswith("$argon2id$")
    engine.dispose()
    assert client.post("/api/logout").status_code == 204
    assert client.get("/api/me", headers={"Cookie": f"{COOKIE}={token}"}).status_code == 401


def test_only_manager_is_seeded_and_workspace_starts_empty(client, database_url):
    assert login(client).status_code == 200
    data = client.get("/api/workspace")
    assert data.headers["Cache-Control"] == "no-store"
    assert all(not data.json()[key] for key in ("conversations", "requests", "proposals"))
    engine = make_engine(database_url)
    with Session(engine) as session:
        manager = session.get(User, 1)
        for key, email, role in [(2, "admin@hse.travel", "admin"), (3, "juliy@hse.travel", "manager")]:
            session.add(User(id=key, agency_id=1, name="Архив", email=email, role=role, plan="Pro",
                             password_hash=manager.password_hash, is_demo=True))
        session.commit()
    for email in ("admin@hse.travel", "juliy@hse.travel"):
        assert client.post("/api/login", json={"email": email, "password": DEMO_PASSWORD}).status_code == 401
    engine.dispose()


def test_disabled_demo_rejects_demo_account(database_url):
    with TestClient(create_app(Settings(database_url=database_url, demo_mode=False))) as client:
        assert client.get("/api/config").json() == {"ai_configured": False}
        assert login(client).status_code == 401


def test_preview_session_works_when_browser_drops_cookies(database_url):
    with TestClient(create_app(Settings(database_url=database_url, preview_session=True))) as client:
        response = login(client)
        header = {"X-TourMate-Session": response.json()["preview_token"]}
        client.cookies.clear()
        assert client.get("/api/me", headers=header).json()["email"] == DEMO_EMAIL
        assert client.get("/api/workspace", headers=header).status_code == 200
        assert client.post("/api/logout", headers=header).status_code == 204
        assert client.get("/api/me", headers=header).status_code == 401
    with TestClient(create_app(Settings(database_url=database_url))) as client:
        assert "preview_token" not in login(client).json()


def test_seed_updates_existing_demo_identities_without_resetting_password(database_url):
    engine = make_engine(database_url)
    with Session(engine) as session:
        manager = session.get(User, 1)
        manager.name = "Старое имя"
        manager.email = "old-manager@tourmate.test"
        old_hash = manager.password_hash
        staff = User(id=3, agency_id=1, name="Сотрудник", email="private@example.test", role="manager",
                     plan="Basic", password_hash=old_hash, is_demo=False)
        session.add(staff)
        agency = session.get(Agency, 1)
        agency.name = "Атлас Тревел"
        agency.email = "hello@atlas.test"
        session.commit()

        seed_demo(session)
        assert manager.name == "Юлий Колчанов"
        assert manager.email == DEMO_EMAIL
        assert manager.password_hash == old_hash
        assert staff.email == "private@example.test"
        assert agency.email == "hello@hse.travel"
    engine.dispose()
