"""Replay the demo scenarios through the API with deterministic OpenAI responses."""

import json
import shutil
import subprocess
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.ai import OpenAIProvider
from app.config import Settings
from app.main import create_app
from app.seed import DEMO_EMAIL, DEMO_PASSWORD
from app.travel_schema import Analysis, TripFields


ROOT = Path(__file__).resolve().parents[2]
DEMOS = ROOT / "demo_materials"
STARTERS = Path(__file__).with_name("materials")


def test_catalog_to_pdf_for_all_demo_chats(database_url):
    pair = dict(destination="Турция", departure_city="Москва", date_from="2027-06-15", date_to="2027-06-22",
                duration=7, adults=2, children=[], currency="RUB", meal_type="Всё включено", budget_max=200000,
                preferred_features=["пляж рядом"])
    family = dict(pair, children=[7], budget_max=220000, hotel_category=5, required_features=["бассейн"],
                  preferred_features=["детский клуб", "пляж рядом"])
    flexible = dict(preferred_features=["пляж рядом"])
    conflict = dict(pair, budget_max=None, currency=None, hotel_category=5, required_features=["бассейн"],
                    preferred_features=None)
    july = dict(pair, date_from="2027-07-07", date_to="2027-07-14")
    scenarios = [
        ("full", family, None, [301, 305]),
        ("changed", pair, None, [301, 326, 306]),
        ("incomplete", flexible, ("09", pair), [301, 326, 306]),
        ("01", family, None, [301, 305]),
        ("02", dict(pair, destination="Египет", departure_city="Санкт-Петербург", date_from="2027-06-16",
                    date_to="2027-06-23", budget_max=175000, hotel_category=4, required_features=["пляж рядом"],
                    preferred_features=["пологий вход"]), None, [304, 327]),
        ("03", dict(pair, destination="Мальдивы", date_from="2027-06-14", duration=8, budget_max=420000,
                    hotel_category=5, meal_type="Полупансион", required_features=["трансфер"],
                    preferred_features=None), None, [303, 328]),
        ("04", dict(july, destination="ОАЭ", budget_max=210000, hotel_category=4, meal_type="Завтрак",
                    required_features=["бассейн"], preferred_features=None), None, [302, 329]),
        ("05", flexible, ("10", dict(july, destination="Сиде", children=[8], budget_max=220000,
                                     required_features=["пляж рядом"], preferred_features=["детский бассейн"])), [331]),
        ("06", conflict, ("11", dict(conflict, budget_max=190000, currency="RUB",
                                     preferred_features=["пляж рядом"])), [301, 326]),
        ("07", dict(family, children=[4, 9], budget_max=230000, required_features=["бассейн", "пляж рядом"],
                    preferred_features=["детский бассейн"]), None, [305, 330, 301]),
        ("08", dict(conflict, budget_max=150000, currency="RUB"), None, [326]),
    ]

    def respond(request):
        context = json.loads(json.loads(request.content)["input"][0]["content"])
        assert context["messages"] and context["client"] == client_name
        if "current_fields" in context:
            assert context["previous_messages"] and follow_up
            assert len(context["messages"]) == len(extra.splitlines())
            expected = follow_up[1]
            changes = list(expected)
        else:
            assert len(context["messages"]) == len(text.splitlines())
            expected, changes = initial, []
        fields = {**dict.fromkeys(TripFields.model_fields), **expected}
        answer = Analysis(**fields, changed_fields=changes, questions=[], missing_fields=[])
        return httpx.Response(200, json={"status": "completed", "output": [
            {"type": "message", "role": "assistant", "content": [
                {"type": "output_text", "text": answer.model_dump_json()}]}]})

    provider = OpenAIProvider("test", "test", httpx.MockTransport(respond))
    with TestClient(create_app(Settings(database_url=database_url), provider)) as client:
        assert client.post("/api/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD}).is_success
        for sample, initial, follow_up, ids in scenarios:
            if sample.isdigit():
                text = next(DEMOS.glob(sample + "_*.txt")).read_text()
                client_name = text.partition(":")[0]
            else:
                text = (STARTERS / (sample + ".txt")).read_text()
                client_name = text.partition("] ")[2].partition(":")[0]
            data = dict(client=client_name, content=text, source="TXT")
            dialog = "/api/conversations/" + client.post("/api/conversations", json=data).json()["id"]
            path = "/api/requests/" + client.post(dialog + "/analyze").json()["id"]
            details = client.get(path).json()
            if follow_up:
                extra = next(DEMOS.glob(follow_up[0] + "_*.txt")).read_text()
                addition = client.post(path + "/messages", json={**data, "content": extra, "revision": details["revision"]})
                revision = addition.json()["revision"]
                result = client.post(dialog + "/analyze", params={"follow_up_revision": revision})
                assert result.json()["id"] == details["id"]
                details = client.get(path).json()
                details["fields"].update(details["pending_update"]["changes"])
            assert client.put(path, json={"fields": details["fields"], "revision": details["revision"]}).is_success
            tours = client.post(path + "/tours").json()["tours"]
            assert [tour["id"] for tour in tours] == ids, sample
            payload = dict(tour_ids=ids, revision=client.get(path).json()["revision"])
            proposal = client.post(path + "/proposals", json=payload)
            assert proposal.status_code == 201, (sample, proposal.text)
            pdf = client.get("/api/proposals/" + proposal.json()["id"] + "/pdf").content
            assert pdf.startswith(b"%PDF-") and pdf.endswith(b"%%EOF\n")
            if shutil.which("pdftotext"):
                document = subprocess.check_output(["pdftotext", "-", "-"], input=pdf).decode()
                assert client_name in document
                assert all(tour["hotel"] in document and str(tour["price"]) in "".join(document.split())
                           for tour in tours)
        workspace = client.get("/api/workspace").json()
        assert len(workspace["proposals"]) == len(workspace["requests"]) == len(scenarios)
