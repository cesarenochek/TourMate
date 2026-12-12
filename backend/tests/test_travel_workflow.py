import json
from pathlib import Path
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import OpenAIProvider, SYSTEM_PROMPT
from fake_ai import MockAIProvider
from app.config import Settings
from app.db import make_engine
from app.main import create_app
from app.models import UsageEvent, UsagePeriod, User
from app.seed import DEMO_EMAIL, DEMO_PASSWORD
from app.usage import current_month

MATERIALS = Path(__file__).with_name("materials")
SAMPLE = (MATERIALS / "full.txt").read_text().strip()


def login(client, email=DEMO_EMAIL):
    assert client.post("/api/login", json={"email": email, "password": DEMO_PASSWORD}).status_code == 200


def import_text(client, name="Яровая Даниела", text=SAMPLE):
    response = client.post("/api/conversations", json={"client": name, "source": "Текст", "content": text})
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
    assert client.post("/api/conversations", json={"client": "Асташов Владислав", "source": "TXT", "content": "пустые даты"}).status_code == 201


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

    pdf_retry = {"Idempotency-Key": str(uuid4())}
    response = client.post(f"/api/requests/{trip_id}/proposals", json=payload, headers=pdf_retry)
    assert response.status_code == 201, response.text
    pdf_id = response.json()["id"]
    assert client.post(f"/api/requests/{trip_id}/proposals", json=payload, headers=pdf_retry).json()["id"] == pdf_id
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

    engine = make_engine(database_url)
    with Session(engine) as session:
        owner = session.get(User, 1)
        session.add(User(id=6, agency_id=1, name="Менеджер", email="another@example.test", role="manager",
                         plan="Basic", password_hash=owner.password_hash, is_demo=False))
        session.commit()
    engine.dispose()
    login(client, "another@example.test")
    assert client.get(f"/api/conversations/{conversation}").status_code == 404
    assert client.get(f"/api/requests/{trip_id}").status_code == 404
    assert client.delete(f"/api/requests/{trip_id}?revision=1&delete_conversation=true").status_code == 404
    assert client.delete(f"/api/conversations/{conversation}").status_code == 404
    assert client.post(f"/api/requests/{trip_id}/messages", json={
        "revision": 1, "source": "Текст", "client": "Клиент", "content": "Уточнение"}).status_code == 404
    assert client.get(f"/api/proposals/{pdf_id}/pdf").status_code == 404
    assert client.get("/api/workspace").json()["tours"] == []
    own = run_analysis(client, import_text(client))
    assert client.post(f"/api/requests/{own}/tours").status_code == 403
    assert client.post(f"/api/requests/{own}/proposals", json=payload).status_code == 403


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
        context = json.loads(body["input"][0]["content"])
        assert context["manager"] == "Юлий Колчанов"
        assert context["client"] == context["messages"][0]["author"] == "Яровая Даниела"
        assert context["messages"][0]["text"] == SAMPLE.splitlines()[0].split(": ", 1)[1]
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


@pytest.fixture
def concurrent_provider():
    barrier = Barrier(2, timeout=10)

    class ConcurrentProvider(MockAIProvider):
        def analyze(self, text):
            barrier.wait()
            return super().analyze(text)

    return ConcurrentProvider()


def test_concurrent_retry_returns_one_stored_analysis(database_url, concurrent_provider):
    with TestClient(create_app(Settings(database_url=database_url), provider=concurrent_provider)) as client:
        login(client)
        dialog = import_text(client)
        path = f"/api/conversations/{dialog}/analyze"
        headers = {"Idempotency-Key": str(uuid4())}
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda _: client.post(path, headers=headers), range(2)))
        assert [response.status_code for response in responses] == [200, 200]
        assert responses[0].json() == responses[1].json()
        workspace = client.get("/api/workspace").json()
        assert [row["id"] for row in workspace["requests"]] == [responses[0].json()["id"]]
        assert workspace["quota"]["ai_used"] == 1


def test_replay_with_missing_result_returns_conflict(client, database_url):
    login(client)
    dialog = import_text(client)
    path = f"/api/conversations/{dialog}/analyze"
    headers = {"Idempotency-Key": str(uuid4())}
    assert client.post(path, headers=headers).is_success
    engine = make_engine(database_url)
    with Session(engine) as session:
        session.scalars(select(UsageEvent)).one().record_id = str(uuid4())
        session.commit()
    engine.dispose()
    assert client.post(path, headers=headers).status_code == 409
    assert client.get("/api/workspace").json()["quota"]["ai_used"] == 1


def test_concurrent_analysis_cannot_overspend(database_url, concurrent_provider):
    engine = make_engine(database_url)
    with Session(engine) as session:
        session.add(UsagePeriod(user_id=1, month=current_month(), ai_used=2199, pdf_used=0))
        session.commit()
    engine.dispose()
    app = create_app(Settings(database_url=database_url), provider=concurrent_provider)
    with TestClient(app) as client:
        login(client)
        ids = [import_text(client), import_text(client, "Сильнова Надежда")]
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


def test_key_missing_rejects_analysis_and_duplicate_import_is_safe(database_url):
    with TestClient(create_app(Settings(database_url=database_url))) as client:
        login(client)
        first = import_text(client)
        assert import_text(client) == first
        assert import_text(client, "Асташов Владислав") != first
        assert client.post("/api/conversations", json={"source": "TXT", "content": "    "}).status_code == 422
        assert client.post(f"/api/conversations/{first}/analyze").status_code == 503
        data = client.get("/api/workspace").json()
        assert data["ai_provider"] == "unavailable"
        assert data["quota"]["ai_used"] == 0
        assert not data["requests"]


def test_catalog_requires_confirmed_conditions_and_reports_no_matches(client):
    login(client)
    conversation = import_text(client)
    headers = {"Idempotency-Key": str(uuid4())}
    path = f"/api/conversations/{conversation}/analyze"
    key = client.post(path, headers=headers).json()["id"]
    assert client.post(path, headers=headers).json()["id"] == key
    assert client.get("/api/workspace").json()["quota"]["ai_used"] == 1
    request = client.get(f"/api/requests/{key}").json()
    fields = request["fields"]
    fields.update(hotel_category=5, required_features=["бассейн"], preferred_features=["детский клуб"])
    assert client.put(f"/api/requests/{key}", json={"fields": fields, "revision": request["revision"]}).status_code == 200
    search = f"/api/requests/{key}/tours"
    response = client.post(search)
    assert response.status_code == 200, response.text
    assert [offer["id"] for offer in response.json()["tours"]] == [301, 305]
    request = client.get(f"/api/requests/{key}").json()
    fields["budget_max"] = 150000
    assert client.put(f"/api/requests/{key}", json={"fields": fields, "revision": request["revision"]}).is_success
    result = client.post(search).json()
    assert not result["tours"] and "186 000 ₽" in result["empty_reason"]
    request = client.get(f"/api/requests/{key}").json()
    fields["budget_max"] = 220000
    fields["departure_city"] = "Казань"
    assert client.put(f"/api/requests/{key}", json={"fields": fields, "revision": request["revision"]}).status_code == 200
    assert client.post(search).json()["tours"] == []
    assert client.post(f"/api/requests/{key}/close").status_code == 200
    assert client.post(search).status_code == 409
    assert client.get(f"/api/requests/{key}").json()["closed"]


@pytest.mark.parametrize("filename, mode", [
    ("changed.txt", "changed"), ("incomplete.txt", "incomplete"), ("full.txt", "timeout"),
    ("full.txt", "invalid"), ("full.txt", "connection"), ("full.txt", "model"), ("full.txt", "malformed")
])
def test_openai_context_and_provider_errors(database_url, filename, mode):
    text = (MATERIALS / filename).read_text().strip()
    def provide(request):
        body = json.loads(request.content)
        messages = json.loads(body["input"][0]["content"])["messages"]
        assert "\n".join(f"[{row['date']}] {row['author']}: {row['text']}" for row in messages) == text
        assert body["instructions"] == SYSTEM_PROMPT
        assert "бюджеты других людей" in SYSTEM_PROMPT
        if mode == "timeout":
            raise httpx.ReadTimeout("timeout", request=request)
        if mode == "connection":
            raise httpx.ConnectError("network", request=request)
        if mode == "model":
            return httpx.Response(404)
        if mode == "malformed":
            return httpx.Response(200, text="gateway error")
        if mode == "invalid":
            answer = "{}"
        else:
            fields = MockAIProvider().analyze(SAMPLE).model_dump(mode="json")
            if mode == "changed":
                fields.update(destination="Турция", budget_max=200000, children=[])
            else:
                fields.update(destination=None, departure_city=None, adults=None,
                              questions=["Кто поедет и из какого города?"])
            answer = json.dumps(fields, ensure_ascii=False)
        return httpx.Response(200, json={"status": "completed", "output": [
            {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": answer}]},
        ]})
    provider = OpenAIProvider("test-key", "gpt-4.1-mini", transport=httpx.MockTransport(provide))
    with TestClient(create_app(Settings(database_url=database_url), provider=provider)) as client:
        login(client)
        dialog = import_text(client, text.partition("] ")[2].partition(": ")[0], text)
        result = client.post(f"/api/conversations/{dialog}/analyze")
        errors = {"timeout": "вовремя", "invalid": "проверку параметров", "connection": "Ошибка связи",
                  "model": "OPENAI_MODEL", "malformed": "формат ответа"}
        if mode in errors:
            assert result.status_code == 502
            assert errors[mode] in result.json()["detail"]
            assert client.get("/api/workspace").json()["quota"]["ai_used"] == 0
        else:
            assert result.status_code == 200, result.text
            details = client.get(f"/api/requests/{result.json()['id']}").json()
            if mode == "changed":
                assert details["fields"]["budget_max"] == 200000
            else:
                assert details["fields"]["adults"] is None
                assert details["questions"] and details["search_missing"]


def test_saved_dialog_is_available_after_application_restart(database_url):
    settings = Settings(database_url=database_url)
    with TestClient(create_app(settings, provider=MockAIProvider())) as first:
        login(first)
        dialog = import_text(first)
        retry = {"Idempotency-Key": str(uuid4())}
        trip = first.post(f"/api/conversations/{dialog}/analyze", headers=retry).json()["id"]
    with TestClient(create_app(settings)) as second:
        login(second)
        assert second.get(f"/api/conversations/{dialog}").json()["request_id"] == trip
        assert second.get(f"/api/requests/{trip}").json()["client"] == "Яровая Даниела"
        assert second.post(f"/api/conversations/{dialog}/analyze", headers=retry).json()["id"] == trip
        assert second.get("/api/workspace").json()["quota"]["ai_used"] == 1


def test_upgrade_preserves_legacy_import_edited_request_pdf_and_usage(client, database_url):
    from app.models import Conversation
    from app.seed import seed_demo

    login(client)
    engine = make_engine(database_url)
    dialog = import_text(client)
    with Session(engine) as session:
        legacy = session.get(Conversation, dialog)
        legacy.messages = [{"text": SAMPLE, "author": None, "date": None}]
        legacy.import_key = None
        session.commit()
    key = run_analysis(client, dialog)
    endpoint = f"/api/requests/{key}"
    detail = client.get(endpoint).json()
    fields = {**detail["fields"], "budget_max": 215000}
    assert client.put(endpoint, json={"revision": detail["revision"], "fields": fields}).is_success
    saved = client.get(endpoint).json()
    assert saved["ai_fields"]["budget_max"] == 220000
    assert saved["fields"]["budget_max"] == 215000
    proposal = client.post(endpoint + "/proposals", json={"revision": saved["revision"], "tour_ids": [301]})
    document = f"/api/proposals/{proposal.json()['id']}/pdf"
    pdf = client.get(document).content
    before = client.get("/api/workspace").json()
    with Session(engine) as session:
        seed_demo(session)
        seed_demo(session)
        assert session.get(Conversation, dialog).messages[0]["text"] == SAMPLE
    assert import_text(client) == dialog
    assert client.get(endpoint).json() == saved
    assert client.get(document).content == pdf
    assert client.get("/api/workspace").json() == before
    assert before["quota"]["pdf_used"] == before["quota"]["ai_used"] == 1
    engine.dispose()
