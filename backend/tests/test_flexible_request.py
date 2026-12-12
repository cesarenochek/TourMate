import json

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.ai import OpenAIProvider
from app.analysis_rules import reconcile_analysis
from app.catalog import catalog
from app.config import Settings
from app.conversation_import import split_transcript
from app.db import make_engine
from app.main import create_app
from app.models import Conversation
from app.seed import DEMO_EMAIL, DEMO_PASSWORD
from app.travel_schema import Analysis, TripFields


TXT = """[09:15] Покупатель (клиент): Египет или ОАЭ, Турцию исключаем.
[09:16] Агент (менеджер): В Турции есть вариант на 5–8 ночей за 180 000 ₽.
[09:17] Покупатель: На весенние каникулы 2027, на 7–10 ночей. Из Москвы.
Нужен пологий вход. Хотелось бы детский клуб и рейс без пересадок.
[09:20] Покупатель: Знакомые потратили 240 тысяч. Не ориентируйтесь на эту сумму."""


def draft(**changes):
    fields = dict.fromkeys(TripFields.model_fields)
    fields.update(changes)
    return Analysis(**fields, missing_fields=["destination", "date_from", "date_to"], questions=[])


def test_legacy_txt_roles_and_flexible_request(database_url):
    def respond(request):
        body = json.loads(request.content)
        schema = body["text"]["format"]["schema"]
        assert {"period_note", "budget_note", "duration_max"} <= set(schema["required"])
        messages = json.loads(body["input"][0]["content"])["messages"]
        assert [row["role"] for row in messages] == ["клиент", "менеджер", "клиент", "клиент"]
        assert messages[2]["date"] == "09:17" and "\nНужен" in messages[2]["text"]
        answer = draft(alternative_destinations=["Египет", "ОАЭ", "египет"], departure_city="Москва",
                       period_note="Весенние каникулы 2027", duration=7, budget_max=240000, currency="RUB",
                       required_features=["пологий вход", "детский клуб"],
                       preferred_features=["пологий вход", "детский клуб", "трансфер"])
        return httpx.Response(200, json={"status": "completed", "output": [
            {"type": "message", "role": "assistant", "content": [
                {"type": "output_text", "text": answer.model_dump_json()}]},
        ]})

    provider = OpenAIProvider("test", "test", httpx.MockTransport(respond))
    with TestClient(create_app(Settings(database_url=database_url), provider=provider)) as client:
        assert client.post("/api/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD}).is_success
        payload = {"client": "Тест", "source": "TXT", "content": TXT}
        key = client.post("/api/conversations", json=payload).json()["id"]
        with Session(make_engine(database_url)) as session:
            session.get(Conversation, key).messages = [{"text": TXT, "author": None, "date": None}]
            session.commit()
        assert client.post("/api/conversations", json=payload).json()["id"] == key
        path = f"/api/conversations/{key}/analyze"
        request_id = client.post(path).json()["id"]
        url = f"/api/requests/{request_id}"
        detail = client.get(url).json()
        fields = detail["fields"]
        assert fields["destination"] == "Египет" and fields["alternative_destinations"] == ["ОАЭ"]
        assert "направление" not in detail["search_missing"] and "destination" not in detail["missing_fields"]
        assert fields["period_note"] == "Весенние каникулы 2027"
        assert fields["date_from"] is fields["date_to"] is None
        assert (fields["duration"], fields["duration_max"]) == (7, 10)
        assert fields["budget_max"] is fields["budget_min"] is fields["currency"] is None
        assert "уточнить" in fields["budget_note"] and "budget_max" in detail["missing_fields"]
        assert fields["required_features"] == ["пологий вход"]
        assert fields["preferred_features"] == ["детский клуб"]
        row = next(r for r in client.get("/api/workspace").json()["requests"] if r["id"] == request_id)
        assert row["destination"] == "Египет или ОАЭ" and row["duration"] == "7–10 ноч."
        fields.update(budget_max=200000, currency="RUB", budget_note=None)
        assert client.put(url, json={"fields": fields, "revision": detail["revision"]}).is_success
        assert client.post(path).status_code == 409
        assert client.get(url).json()["fields"] == fields


def test_later_confirmation_and_exact_duration_win():
    messages = split_transcript(TXT + "\n[09:35] Покупатель: Наш бюджет до 240 000 ₽. Ровно 7 ночей. Нужен трансфер.",
                                "Тест", "Агент")
    answer = draft(destination="ОАЭ", duration=7, budget_max=240000, currency="RUB", preferred_features=["трансфер"])
    result = reconcile_analysis(answer, messages, "Тест")
    assert result.budget_max == 240000 and result.currency == "RUB" and result.budget_note is None
    assert result.duration == 7 and result.duration_max is None
    assert result.preferred_features == ["трансфер"]


def test_range_search_includes_alternatives_and_respects_both_bounds():
    fields = draft(destination="ОАЭ", alternative_destinations=["Мальдивы"], departure_city="Москва",
                   adults=2, children=[], date_from="2027-06-01", date_to="2027-07-30", duration=7, duration_max=8)
    assert [t["id"] for t in catalog.search(fields)] == [302, 329, 303, 328]
    assert [t["id"] for t in catalog.search(fields.model_copy(update={"duration_max": None}))] == [302, 329]
    assert [t["id"] for t in catalog.search(fields.model_copy(update={"duration": 8}))] == [303, 328]
    assert not catalog.search(fields.model_copy(update={"budget_max": 190000}))
    with pytest.raises(ValidationError):
        draft(duration=8, duration_max=7)
    spring = draft(date_from="2027-03-01", date_to="2027-03-06")
    assert "нет туров на этот период" in catalog.empty_reason(spring)
