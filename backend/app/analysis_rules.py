"""Reconcile the extracted draft before saving it. Never rewrite a manager's edits."""

import re

from .travel_schema import Analysis


NIGHT_RANGE = re.compile(r"\b(?:от\s+)?(\d{1,3})\s*(?:[-–—]|до)\s*(\d{1,3})\s*ноч", re.I)
OTHER_NIGHTS = re.compile(r"\b(?:\d+\s*ноч|ноч(?:ь|и|ей)\s*[-—:]?\s*\d+)", re.I)
AMOUNT = re.compile(r"(?<!\d)(\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,3}|\d{1,10})\s*(тыс\w*|₽|руб\w*|€|\$|евро|доллар\w*)", re.I)
DISMISSED = re.compile(r"\bне (?:ориентируйтесь на|учитывайте) (?:эту )?(?:сумму|цену|цифру)\b", re.I)


def client_texts(messages: list[dict], client: str) -> list[str]:
    names = {client.casefold(), " ".join(reversed(client.casefold().split())), "клиент"}
    return [message["text"] for message in messages
            if (message.get("role") == "клиент" if message.get("role")
                else (message.get("author") or "").casefold() in names)]


def reconcile_budget(draft: Analysis, texts: list[str]) -> None:
    # Only override a figure when a single, unambiguous amount was explicitly dismissed
    # in the same client message. Leave negotiations and later corrections to the model.
    mentions = [(match, text) for text in texts for match in AMOUNT.finditer(text)]
    if len(mentions) != 1:
        return
    match, text = mentions[0]
    if not DISMISSED.search(text, match.end()):
        return
    rejected = int("".join(match[1].split())) * (1000 if match[2].lower().startswith("тыс") else 1)
    if draft.budget_min == rejected:
        draft.budget_min = None
    if draft.budget_max == rejected:
        draft.budget_max = None
    if draft.budget_min is None and draft.budget_max is None:
        draft.currency = None
        draft.budget_note = "Клиент просит не учитывать названную сумму. Бюджет нужно уточнить."
        if "budget_max" not in draft.missing_fields:
            draft.missing_fields.append("budget_max")


def reconcile_analysis(draft: Analysis, messages: list[dict], client: str) -> Analysis:
    texts = client_texts(messages, client)
    reconcile_budget(draft, texts)

    # Recover a collapsed range only when the model picked one of its endpoints.
    ranges = [match for text in texts for match in NIGHT_RANGE.finditer(text)]
    if (len(ranges) == 1 and draft.duration_max is None
            and not any(OTHER_NIGHTS.search(NIGHT_RANGE.sub("", text)) for text in texts)):
        low, high = map(int, ranges[0].groups())
        if 1 <= low < high <= 365 and draft.duration in (low, high):
            draft.duration, draft.duration_max = low, high

    places = {}
    for place in [draft.destination, *(draft.alternative_destinations or [])]:
        if place:
            places.setdefault(place.casefold().replace("ё", "е"), place)
    if places:
        first, *others = places.values()
        draft.destination = first
        draft.alternative_destinations = others or None

    required = list(dict.fromkeys(draft.required_features or []))
    preferred = list(dict.fromkeys(draft.preferred_features or []))
    # Resolve conflicts using the wording of the client, not the manager's questions.
    sentences = [part for text in texts for part in re.split(r"[.!?\n]", text.casefold())]
    for feature in set(required) & set(preferred):
        mentions = [sentence for sentence in sentences if feature in sentence]
        if (mentions and all(re.search(r"\b(хотелось бы|желательно|по возможности)\b", s)
                             and not re.search(r"\b(обязател\w*|необходим\w*|нуж\w*)", s) for s in mentions)):
            required.remove(feature)
    if ("трансфер" in preferred and any("пересад" in s for s in sentences)
            and not any(re.search(r"трансфер|встрет|встреч|довез|достав|до отеля", s) for s in sentences)):
        preferred.remove("трансфер")
    draft.required_features = required or None
    draft.preferred_features = [feature for feature in preferred if feature not in required] or None
    draft.missing_fields = [key for key in dict.fromkeys(draft.missing_fields) if getattr(draft, key) is None]
    return draft
