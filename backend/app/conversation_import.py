import json
from datetime import datetime

from .travel_schema import ConversationImport


def extract_text(value: object) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "".join(part if isinstance(part, str) else
                       part["text"] if isinstance(part, dict) and isinstance(part.get("text"), str) else ""
                       for part in value)
    return ""


def message_date(value: object) -> str | None:
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value).isoformat()
        except ValueError:
            pass
    return None


def parse_import(payload: ConversationImport) -> tuple[str, list[dict]]:
    if payload.source != "Telegram":
        return payload.client or "Клиент", [{"text": payload.content, "author": None, "date": None}]

    try:
        document = json.loads(payload.content.lstrip("\ufeff"))
    except (ValueError, RecursionError) as error:
        raise ValueError("Добавьте корректный JSON-экспорт одного чата Telegram.") from error
    if not isinstance(document, dict) or not isinstance(document.get("messages"), list):
        raise ValueError("Ожидается JSON-экспорт одного чата Telegram Desktop.")
    messages = []
    for row in document["messages"]:
        if not isinstance(row, dict) or row.get("type") == "service":
            continue
        text = extract_text(row.get("text")).strip()
        if text:
            author = row.get("from")
            messages.append({"text": text, "author": author[:160] if isinstance(author, str) else None,
                             "date": message_date(row.get("date"))})
    if not messages:
        raise ValueError("В экспорте нет текстовых сообщений.")
    name = document.get("name")
    client = payload.client or (name[:160].strip() if isinstance(name, str) else "")
    if not client:
        raise ValueError("Введите имя клиента.")
    return client, messages
