import json
import re
from datetime import datetime
from hashlib import sha256
from time import time
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Conversation, User
from .travel_schema import ConversationImport, MAX_IMPORT_LENGTH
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


TIME_PREFIX = re.compile(r"^\[((?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)\]\s*")
ROLE_SUFFIX = re.compile(r"\((клиент|менеджер)\)$", re.I)


def split_transcript(content: str, client: str, manager: str, known_roles: dict | None = None) -> list[dict]:
    """Keep clock-only timestamps and carry explicit speaker roles across TXT messages."""
    speakers = {client.casefold(), manager.casefold(), "менеджер", "клиент",
                " ".join(reversed(client.casefold().split()))}
    roles = dict(known_roles or {})
    messages = []
    for line in content.lstrip("\ufeff").splitlines():
        stripped = line.strip()
        clock = TIME_PREFIX.match(stripped)
        prefix, separator, body = stripped[clock.end() if clock else 0:].partition(":")
        label = ROLE_SUFFIX.search(prefix.strip())
        author = ROLE_SUFFIX.sub("", prefix.strip()).strip()
        name = author.casefold()
        if (separator and body.strip() and 0 < len(author) <= 160
                and (label or clock or name in roles or name in speakers)):
            if label:
                roles[name] = label[1].casefold()
            message = {"text": body.strip(), "author": author, "date": clock[1] if clock else None}
            if name in roles:
                message["role"] = roles[name]
            messages.append(message)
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


def extend_transcript(item: Conversation, manager: str, payload: ConversationImport) -> list[dict]:
    previous = read_messages(item, manager)
    if payload.client != item.client:
        raise ValueError("Клиент переписки не совпадает с заявкой.")
    if payload.source == "Telegram":
        _, incoming = parse_import(payload, manager)
    else:
        roles = {m["author"].casefold(): m["role"] for m in previous if m.get("role") and m.get("author")}
        incoming = split_transcript(payload.content, item.client, manager, roles)

    # A chat export can include the entire prior history or just its last few messages.
    # Compare contiguous runs, keeping repetitions within the new conversation intact.
    def signature(message):
        return (message.get("author"), message.get("date"), message["text"])

    old = [signature(m) for m in previous]
    new = [signature(m) for m in incoming]
    overlap = 0
    for i, row in enumerate(old):
        if row != new[0]:
            continue
        size = min(len(old) - i, len(new))
        if old[i:i + size] == new[:size]:
            overlap = size
            break
    if overlap == len(new):
        raise ValueError("Эти сообщения уже есть в диалоге.")
    combined = previous + incoming[overlap:]
    if sum(len(row["text"]) for row in combined) > MAX_IMPORT_LENGTH:
        raise ValueError("Вся переписка должна быть не длиннее 60 000 символов.")
    return combined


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
