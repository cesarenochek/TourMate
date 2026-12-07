import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import MockAIProvider, OpenAIProvider
from app.config import Settings
from app.db import make_engine
from app.main import create_app
from app.models import UsageEvent, UsagePeriod
from app.seed import DEMO_PASSWORD, DEMO_USERS
from app.usage import current_month

SAMPLE = "Турция, вылет из Москвы. 2 взрослых, ребёнку 7 лет. На 7 ночей с 2027-06-15 по 2027-06-22. Бюджет до 220 000 ₽, всё включено."


DEMO_EMAILS = {user_id: email for user_id, _, _, email, _, _ in DEMO_USERS}


def login(client, user_id=1):
    assert client.post("/api/login", json={"email": DEMO_EMAILS[user_id], "password": DEMO_PASSWORD}).status_code == 200


def import_text(client):
    response = client.post("/api/conversations", json={"client": "Тестовый клиент", "source": "Текст", "content": SAMPLE})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def run_analysis(client, conversation):
    response = client.post(f"/api/conversations/{conversation}/analyze")
    assert response.status_code == 200, response.text
    return response.json()["id"]


def test_import_telegram_retains_text_author_and_date(client):
    login(client)
    payload = {"name": "Клиент из Telegram", "messages": [
        {"type": "service", "text": "Игнорируется"},
        {"type": "message", "from": "Клиент", "text": ["Цена ", {"type": "bold", "text": "до 200 000 ₽"}],
         "date": "2027-01-03T17:21:00"},
    ]}
    response = client.post("/api/conversations", json={"source": "Telegram", "content": json.dumps(payload)})
    assert response.status_code == 201
    detail = client.get(f"/api/conversations/{response.json()['id']}").json()
    assert detail["messages"] == [{"text": "Цена до 200 000 ₽", "author": "Клиент", "date": "2027-01-03T17:21:00"}]
    assert client.post("/api/conversations", json={"source": "Telegram", "content": "{}"}).status_code == 422
    assert client.post("/api/conversations", json={"source": "TXT", "content": "пустые даты"}).status_code == 201


def test_analysis_edit_pdf_download_and_personal_usage(client, database_url, monkeypatch):
    login(client)
    conversation = import_text(client)
    trip_id = run_analysis(client, conversation)
    assert run_analysis(client, conversation) == trip_id
    trip = client.get(f"/api/requests/{trip_id}").json()
    assert trip["provider"] == "mock" and not trip["confirmed"]
    assert trip["fields"]["destination"] == "Турция"
    assert trip["fields"]["children"] == [7]
    assert trip["fields"]["budget_max"] == 220000
    assert trip["fields"]["vacation_type"] is None
    payload = {"tour_ids": [301], "revision": trip["revision"], "comment": "Семейный отдых"}
    assert client.post(f"/api/requests/{trip_id}/proposals", json=payload).status_code == 409
    trip["fields"]["hotel_preferences"] = "Детский клуб"
    saved = client.put(f"/api/requests/{trip_id}", json={"fields": trip["fields"], "revision": trip["revision"]})
    assert saved.status_code == 200, saved.text
    assert client.put(f"/api/requests/{trip_id}", json={"fields": trip["fields"], "revision": trip["revision"]}).status_code == 409
    updated = client.get(f"/api/requests/{trip_id}").json()
    assert updated["fields"]["hotel_preferences"] == "Детский клуб"
    payload["revision"] = updated["revision"]
    wrong_tour = client.post(f"/api/requests/{trip_id}/proposals", json={**payload, "tour_ids": [9999]})
    assert wrong_tour.status_code == 422
    def fail_render(**_):
        raise RuntimeError("Renderer unavailable")

    with monkeypatch.context() as render_error:
        render_error.setattr("app.workflow.render_proposal", fail_render)
        assert client.post(f"/api/requests/{trip_id}/proposals", json=payload).status_code == 500
        assert client.get("/api/workspace").json()["quota"]["pdf_used"] == 0

    response = client.post(f"/api/requests/{trip_id}/proposals", json=payload)
    assert response.status_code == 201, response.text
    pdf_id = response.json()["id"]
    document = client.get(f"/api/proposals/{pdf_id}/pdf")
    assert document.headers["content-type"] == "application/pdf"
    assert document.content.startswith(b"%PDF-")
    assert document.content.endswith(b"%%EOF\n")
    data = client.get("/api/workspace").json()
    assert any(item["id"] == pdf_id and item["downloadable"] for item in data["proposals"])
    assert (data["quota"]["ai_used"], data["quota"]["pdf_used"]) == (2, 1)
    engine = make_engine(database_url)
    with Session(engine) as session:
        events = session.scalars(select(UsageEvent)).all()
        assert sorted(event.kind for event in events) == ["ai", "ai", "pdf"]
        session.get(UsagePeriod, (1, current_month())).pdf_used = 100
        session.commit()
    assert client.post(f"/api/requests/{trip_id}/proposals", json=payload).status_code == 409
    engine.dispose()

    for user_id in (3, 4):
        login(client, user_id)
        assert client.get(f"/api/conversations/{conversation}").status_code == 404
        assert client.get(f"/api/requests/{trip_id}").status_code == 404
        assert client.get(f"/api/proposals/{pdf_id}/pdf").status_code == 404
    login(client, 2)
    assert client.get(f"/api/requests/{trip_id}").json()["editable"] is False
    assert client.get(f"/api/proposals/{pdf_id}/pdf").content == document.content
    assert client.post(f"/api/requests/{trip_id}/proposals", json=payload).status_code == 404


@pytest.mark.parametrize("fails", [False, True])
def test_openai_responses_contract_and_failure_does_not_spend(database_url, fails):
    def handle(request):
        assert request.url == "https://api.openai.com/v1/responses"
        assert request.headers["Authorization"] == "Bearer test-key"
        body = json.loads(request.content)
        assert body["model"] == "gpt-4.1-mini"
        assert not body["store"]
        assert body["text"]["format"]["strict"]
        assert body["text"]["format"]["schema"]["additionalProperties"] is False
        assert SAMPLE in body["input"][0]["content"]
        if fails:
            return httpx.Response(429)
        result = MockAIProvider().analyze(SAMPLE).model_dump_json()
        return httpx.Response(200, json={"status": "completed", "output": [
            {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": result}]},
        ]})

    provider = OpenAIProvider("test-key", "gpt-4.1-mini", transport=httpx.MockTransport(handle))
    with TestClient(create_app(Settings(database_url=database_url), provider=provider)) as client:
        login(client)
        conversation = import_text(client)
        response = client.post(f"/api/conversations/{conversation}/analyze")
        data = client.get("/api/workspace").json()
        assert data["ai_provider"] == "openai"
        assert response.status_code == (502 if fails else 200)
        assert data["quota"]["ai_used"] == (0 if fails else 1)
        if not fails:
            detail = client.get(f"/api/requests/{response.json()['id']}").json()
            assert detail["provider"] == "openai"


def test_concurrent_analysis_cannot_overspend(database_url):
    barrier = Barrier(2, timeout=10)

    class ConcurrentProvider(MockAIProvider):
        def analyze(self, text):
            barrier.wait()
            return super().analyze(text)

    engine = make_engine(database_url)
    with Session(engine) as session:
        session.add(UsagePeriod(user_id=1, month=current_month(), ai_used=2199, pdf_used=0))
        session.commit()
    engine.dispose()
    app = create_app(Settings(database_url=database_url), provider=ConcurrentProvider())
    with TestClient(app) as client:
        login(client)
        ids = [import_text(client), import_text(client)]
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda key: client.post(f"/api/conversations/{key}/analyze"), ids))
        assert sorted(response.status_code for response in responses) == [200, 409]
        data = client.get("/api/workspace").json()
        assert data["quota"]["ai_used"] == 2200
        assert sum(isinstance(item["id"], str) for item in data["requests"]) == 1


def test_illustrated_catalog_exposes_only_demo_assets(client):
    login(client)
    catalog = client.get("/api/workspace").json()["tours"]
    assert {301, 302, 303, 304}.issubset({tour["id"] for tour in catalog})
    for tour in catalog:
        assert tour["date_from"] < tour["date_to"]
        assert tour["capacity"] > 0
        photo = client.get(f"/api/tour-photos/{tour['photo']}")
        assert photo.status_code == 200
        assert photo.headers["content-type"] == "image/webp"
        assert photo.content[8:12] == b"WEBP"
