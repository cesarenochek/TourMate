from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import make_engine
from app.models import Conversation, User
from app.seed import DEMO_PASSWORD, seed_demo
from test_follow_up import start, document


def test_search_with_manual_conditions_and_checked_proposal(client):
    _, trip, saved = start(client)
    conditions = ["Бассейн", "Пологий вход", "Подогрев воды", "Всё включено", "подогрев воды"]
    fields = dict(saved["fields"], restrictions=conditions, budget_max=230000)
    assert client.put(trip, json={"revision": saved["revision"], "fields": fields}).is_success
    details = client.get(trip).json()
    assert details["manual_checks"] == ["Подогрев воды"]
    assert details["fields"]["restrictions"] == conditions
    results = client.post(trip + "/tours").json()
    assert results["manual_checks"] == details["manual_checks"]
    assert [row["id"] for row in results["tours"]] == [330]
    workspace = client.get("/api/workspace").json()
    assert workspace["requests"][0]["status"] == "Туры подобраны"
    payload = {"tour_ids": [330], "revision": details["revision"]}
    for checks in [[], ["Другая проверка"]]:
        res = client.post(trip + "/proposals", json={**payload, "checked_restrictions": checks})
        assert res.status_code == 422 and "Подогрев воды" in res.json()["detail"]
    payload["checked_restrictions"] = details["manual_checks"]
    assert client.post(trip + "/proposals", json={**payload, "tour_ids": [301]}).status_code == 422
    assert client.get("/api/workspace").json()["quota"]["pdf_used"] == 0
    response = client.post(trip + "/proposals", json=payload)
    assert response.status_code == 201
    assert client.get("/api/proposals/" + response.json()["id"] + "/pdf").content.startswith(b"%PDF-")


def test_delete_separately_and_preserve_pdf(client, database_url):
    dialog, trip, saved = start(client)
    pdf, content = document(client, trip, saved["revision"], [301])
    quota = client.get("/api/workspace").json()["quota"]
    assert client.delete(dialog, params={"revision": 0}).status_code == 409
    assert client.delete(trip, params={"revision": 0}).status_code == 409
    assert client.delete(dialog, params={"revision": saved["revision"]}).status_code == 204
    assert client.get(dialog).status_code == 404
    retained = client.get(trip).json()
    assert not retained["has_messages"] and retained["fields"] == saved["fields"]
    assert client.get(pdf).content == content
    assert client.delete(trip, params={"revision": retained["revision"]}).status_code == 204
    assert client.get(trip).status_code == 404
    assert client.get(pdf).content == content
    engine = make_engine(database_url)
    with Session(engine) as session:
        seed_demo(session)
        assert session.get(Conversation, saved["conversation_id"]) is None
        assert len(session.scalars(select(Conversation)).all()) == 2
        session.add(User(id=6, name="Другой менеджер", agency_id=1, email="other@example.test", plan="Pro",
                         role="manager", password_hash=session.get(User, 1).password_hash))
        session.commit()
    engine.dispose()
    data = client.get("/api/workspace").json()
    assert data["quota"] == quota and not data["requests"]
    assert data["proposals"][0]["request_id"] is None
    assert client.post("/api/login", json={"email": "other@example.test", "password": DEMO_PASSWORD}).is_success
    assert client.get(pdf).status_code == 404
    assert client.get("/api/workspace").json()["proposals"] == []


def test_remove_request_keep_dialog_and_reanalyze(client, database_url):
    dialog, trip, saved = start(client)
    assert client.delete(trip, params={"revision": saved["revision"]}).status_code == 204
    assert client.get(trip).status_code == 404
    assert client.get(dialog).json()["request_id"] is None
    new_trip = "/api/requests/" + client.post(dialog + "/analyze").json()["id"]
    assert new_trip != trip
    assert client.delete(new_trip, params={"revision": 1, "delete_conversation": True}).status_code == 204
    assert client.get(dialog).status_code == 404
    assert client.get(new_trip).status_code == 404
    other = client.get("/api/workspace").json()["conversations"][0]["id"]
    assert client.delete("/api/conversations/" + other).status_code == 204
    engine = make_engine(database_url)
    with Session(engine) as session:
        seed_demo(session)
        assert len(session.scalars(select(Conversation)).all()) == 1
        seed_demo(session, reset=True)
        assert len(session.scalars(select(Conversation)).all()) == 3
    engine.dispose()
