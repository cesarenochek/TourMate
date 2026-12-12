import json
from datetime import date
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import AIUnavailable
from app.catalog import TOURS
from app.config import Settings
from app.db import make_engine
from app.main import create_app
from app.models import Conversation
from app.seed import DEMO_EMAIL, DEMO_PASSWORD, seed_demo
from fake_ai import MockAIProvider


def start(client):
    assert client.post("/api/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD}).is_success
    workspace = client.get("/api/workspace").json()
    full = next(row for row in workspace["conversations"] if "файлом" in row["message"])
    url = "/api/conversations/" + full["id"]
    trip = "/api/requests/" + client.post(url + "/analyze").json()["id"]
    detail = client.get(trip).json()
    fields = {**detail["fields"], "hotel_category": 5, "hotel_preferences": "Тихий номер"}
    assert client.put(trip, json={"revision": detail["revision"], "fields": fields}).is_success
    return url, trip, client.get(trip).json()


def document(client, path, revision, ids):
    result = client.post(path + "/proposals", json={"revision": revision, "tour_ids": ids})
    assert result.status_code == 201, result.text
    url = "/api/proposals/" + result.json()["id"] + "/pdf"
    pdf = client.get(url).content
    assert pdf.startswith(b"%PDF-") and pdf.endswith(b"%%EOF\n")
    return url, pdf


def test_review_changes_protects_manual_fields_and_old_proposal(database_url):
    class Provider(MockAIProvider):
        attempts = 0

        def analyze(self, text):
            context = json.loads(text)
            if "current_fields" not in context:
                return super().analyze(text)
            assert context["current_fields"]["hotel_preferences"] == "Тихий номер"
            assert context["previous_messages"] == messages
            assert len(context["messages"]) == 2
            self.attempts += 1
            if self.attempts == 1:
                raise AIUnavailable("Ошибка связи")
            answer = super().analyze("Бюджет до 190 000 ₽")
            answer.changed_fields = ["budget_max", "hotel_category"]
            return answer

    with TestClient(create_app(Settings(database_url=database_url), Provider())) as client:
        dialog, trip, saved = start(client)
        url, old = document(client, trip, saved["revision"], [301, 305])
        messages = client.get(dialog).json()["messages"]
        last = messages[-1]
        payload = {"source": "TXT", "client": saved["client"], "revision": saved["revision"],
                   "content": f"[{last['date']}] {last['author']}: {last['text']}\n"
                              "Клиент: Бюджет до 190 000 ₽.\nКлиент: Звёзды теперь не важны."}
        assert client.post(trip + "/messages", json={**payload, "client": "Другой"}).status_code == 422
        assert client.post(trip + "/messages", json=payload).is_success
        assert client.post(trip + "/messages", json=payload).status_code == 409
        pending = client.get(trip).json()
        assert client.post(trip + "/messages", json={**payload, "revision": pending["revision"]}).status_code == 422
        assert len(client.get(dialog).json()["messages"]) == len(messages) + 2
        assert client.post(trip + "/tours").status_code == 409
        assert client.post(dialog + "/analyze").status_code == 409
        assert client.post(trip + "/close").status_code == 409
        endpoint = dialog + "/analyze?follow_up_revision=" + str(pending["revision"])
        headers = {"Idempotency-Key": str(uuid4())}
        assert client.post(endpoint, headers=headers).status_code == 502
        assert client.get(trip).json() == pending
        assert client.post(endpoint, headers=headers).is_success
        assert client.post(endpoint, headers=headers).is_success
        assert client.post(endpoint).status_code == 409
        review = client.get(trip).json()
        assert review["fields"] == saved["fields"]
        assert review["pending_update"]["changes"] == {"budget_max": 190000, "hotel_category": None}
        edit = {**review["fields"], "budget_max": 190000}
        assert client.put(trip, json={"revision": review["revision"], "fields": edit}).is_success
        updated = client.get(trip).json()
        assert updated["fields"] == edit and not updated["pending_update"]
        assert updated["ai_fields"]["budget_max"] == 190000 and updated["ai_fields"]["hotel_category"] is None
        assert [row["id"] for row in client.post(trip + "/tours").json()["tours"]] == [301]
        assert client.post(trip + "/proposals", json={"revision": updated["revision"], "tour_ids": [305]}).status_code == 422
        _, new = document(client, trip, updated["revision"], [301])
        assert old != new and client.get(url).content == old
        workspace = client.get("/api/workspace").json()
        assert len(workspace["requests"]) == 1 and len(workspace["proposals"]) == 2
        assert workspace["quota"]["ai_used"] == 2 and workspace["quota"]["pdf_used"] == 2
        assert client.post(trip + "/close").is_success
        payload.update(revision=client.get(trip).json()["revision"], content="Ещё сообщение")
        assert client.post(trip + "/messages", json=payload).status_code == 409


def test_demo_reset_keeps_request_quota_and_pdf_then_accepts_manual_followup(client, database_url):
    dialog, trip, saved = start(client)
    url, pdf = document(client, trip, saved["revision"], [301])
    quota = client.get("/api/workspace").json()["quota"]
    engine = make_engine(database_url)
    with Session(engine) as session:
        seed_demo(session, reset=True)
        seed_demo(session)
        assert session.get(Conversation, saved["conversation_id"]).messages == []
        assert len(session.scalars(select(Conversation)).all()) == 4
    engine.dispose()
    workspace = client.get("/api/workspace").json()
    assert len(workspace["conversations"]) == 3 and all(not row["request_id"] for row in workspace["conversations"])
    assert client.get(trip).json() == {**saved, "has_messages": False}
    assert client.get(url).content == pdf
    chat = json.dumps({"messages": [{"text": "Рассмотрим другие даты", "from": saved["client"]}]})
    assert client.post(trip + "/messages", json={"revision": saved["revision"], "source": "Telegram",
                                                "content": chat, "client": saved["client"]}).is_success
    assert client.get(dialog).json()["pending_start"] == 0
    detail = client.get(trip).json()
    assert client.put(trip, json={"revision": detail["revision"], "fields": {**saved["fields"], "duration": 8}}).is_success
    assert client.get(trip).json()["fields"]["duration"] == 8
    assert client.get("/api/workspace").json()["quota"] == quota


def test_catalog_dates_and_spring_family_proposal(client):
    assert len(set(tour["id"] for tour in TOURS)) == len(TOURS) >= 25
    for offer in TOURS:
        assert (date.fromisoformat(offer["date_to"]) - date.fromisoformat(offer["date_from"])).days == offer["nights"]
    _, trip, saved = start(client)
    fields = dict(saved["fields"], destination="Египет", alternative_destinations=["ОАЭ"], hotel_category=None,
                  date_from="2027-03-20", date_to="2027-03-31", duration=7, duration_max=10,
                  budget_max=None, currency=None, meal_type=None, adults=2, children=[12, 5],
                  required_features=["пляж рядом", "пологий вход"], preferred_features=["детский клуб"])
    assert client.put(trip, json={"revision": saved["revision"], "fields": fields}).is_success
    tours = client.post(trip + "/tours").json()["tours"]
    assert [offer["id"] for offer in tours] == [307, 309, 310, 308]
    document(client, trip, client.get(trip).json()["revision"], [307, 309])
