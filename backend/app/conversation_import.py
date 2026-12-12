import json
from datetime import datetime
from hashlib import sha256
from time import time
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Conversation, User
from .travel_schema import ConversationImport
from .usage import current_date, insert_ignoring_conflicts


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


def split_transcript(content: str, client: str, manager: str) -> list[dict]:
    """Recognize labelled TXT lines. Keep free text, timestamps and continuations intact."""
    speakers = {client.casefold(), manager.casefold(), "менеджер", "клиент",
                " ".join(reversed(client.casefold().split()))}
    messages = []
    for line in content.lstrip("\ufeff").splitlines():
        author, separator, body = line.partition(":")
        if separator and body.strip() and author.strip().casefold() in speakers:
            messages.append({"text": body.strip(), "author": author.strip(), "date": None})
        elif messages:
            messages[-1]["text"] += "\n" + line
        elif line.strip():
            return [{"text": content, "author": None, "date": None}]
    return messages or [{"text": content, "author": None, "date": None}]


def read_messages(item: Conversation, manager: str) -> list[dict]:
    # Earlier versions stored entire TXT transcripts as a single anonymous message.
    messages = item.messages
    if len(messages) == 1 and not messages[0].get("author") and not messages[0].get("date"):
        return split_transcript(messages[0]["text"].strip(), item.client, manager)
    return messages


def save_import(session: Session, user: User, payload: ConversationImport) -> str:
    client, messages = parse_import(payload, user.name)
    digest = sha256(json.dumps([user.id, client, messages], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    candidates = session.scalars(select(Conversation).where(
        Conversation.owner_id == user.id, Conversation.client == client))
    for candidate in candidates:
        if read_messages(candidate, user.name) == messages:
            return candidate.id
    key = str(uuid4())
    statement = insert_ignoring_conflicts(session, Conversation).values(
        id=key, owner_id=user.id, client=client, source=payload.channel or payload.source, messages=messages,
        created_on=current_date(), created_at=int(time() * 1000), import_key=digest,
    ).on_conflict_do_nothing(index_elements=["import_key"]).returning(Conversation.id)
    if session.scalar(statement) is not None:
        return key
    return session.scalars(select(Conversation.id).where(Conversation.import_key == digest)).one()


def parse_import(payload: ConversationImport, manager: str) -> tuple[str, list[dict]]:
    if payload.source != "Telegram":
        return payload.client, split_transcript(payload.content, payload.client, manager)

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
