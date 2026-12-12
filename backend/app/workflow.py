import json
import logging
from datetime import datetime
from hashlib import sha256
from time import perf_counter, time
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, defer

from .ai import AIProvider, AIUnavailable
from .analysis_rules import reconcile_analysis
from .catalog import catalog, missing_search, restriction_checks
from .conversation_import import extend_transcript, read_messages, save_import
from .models import Agency, Conversation, Proposal, TravelRequest, User
from .pdf import render_proposal
from .travel_schema import ConfirmRequest, ConversationImport, FollowUp, ProposalCreate, TripFields
from .usage import check_quota, current_date, debit, saved_operation

logger = logging.getLogger("uvicorn.error.tourmate")


def stamp():
    return int(time() * 1000)


def record_date(created_on, updated_at):
    if updated_at is None:
        return created_on.isoformat()
    return datetime.fromtimestamp(updated_at / 1000, ZoneInfo("Europe/Moscow")).date().isoformat()


def fingerprint(value) -> str:
    return sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def operation_id(user: User, kind: str, key: UUID | None) -> str:
    return str(uuid5(NAMESPACE_URL, f"tourmate/{user.id}/{kind}/{key}")) if key else str(uuid4())


def find_conversation(session: Session, user: User, key: str, *, lock: bool = False):
    query = select(Conversation).where(Conversation.id == key, Conversation.owner_id == user.id)
    item = session.scalar(query.with_for_update() if lock else query)
    if item is None or not item.messages:
        raise HTTPException(404, "Диалог недоступен.")
    return item


def find_request(session: Session, user: User, key: str, *, lock: bool = False):
    query = select(TravelRequest, Conversation).join(Conversation).where(
        TravelRequest.id == key, Conversation.owner_id == user.id)
    row = session.execute(query.with_for_update() if lock else query).one_or_none()
    if row is None:
        raise HTTPException(404, "Заявка недоступна.")
    return row


def replay_analysis(session: Session, conversation_id: str, record_id: str) -> dict:
    provider = session.scalar(select(TravelRequest.provider).where(
        TravelRequest.id == record_id, TravelRequest.conversation_id == conversation_id))
    if provider is None:
        raise HTTPException(409, "Заявка прошлого анализа недоступна. Откройте диалог заново.")
    return {"id": record_id, "provider": provider}


def request_details(item: TravelRequest, conversation: Conversation) -> dict:
    fields = TripFields.model_validate(item.fields)
    return {"id": item.id, "client": conversation.client, "conversation_id": conversation.id,
            "fields": fields.model_dump(mode="json"), "ai_fields": item.ai_fields, "missing_fields": item.missing_fields,
            "search_missing": missing_search(fields), "manual_checks": restriction_checks(fields)[1],
            "questions": item.questions,
            "has_messages": bool(conversation.messages), "pending_update": item.pending_update,
            "provider": item.provider, "confirmed": item.confirmed, "revision": item.revision,
            "editable": not item.closed_at, "closed": bool(item.closed_at)}


def request_status(travel: TravelRequest, fields: TripFields, proposed: bool):
    if travel.closed_at:
        return "Закрыто"
    if travel.pending_update:
        return "На проверке"
    if proposed:
        return "КП сформировано"
    if missing_search(fields) or (not travel.confirmed and travel.questions):
        return "Требуется уточнение"
    if not travel.confirmed:
        return "На проверке"
    return "Туры подобраны" if travel.searched_at else "Готова к подбору"


def list_records(session: Session, user: User) -> tuple[list[dict], list[dict], list[dict]]:
    items = session.execute(
        select(Conversation, TravelRequest).outerjoin(TravelRequest, TravelRequest.conversation_id == Conversation.id)
        .where(Conversation.owner_id == user.id)
        .order_by(func.coalesce(TravelRequest.updated_at, Conversation.created_at).desc().nulls_last(),
                  Conversation.created_on.desc(), Conversation.id))
    proposals = session.scalars(
        select(Proposal).options(defer(Proposal.pdf)).where(Proposal.owner_id == user.id)
        .order_by(Proposal.created_on.desc(), Proposal.created_at.desc().nulls_last(), Proposal.id)).all()
    proposed = {(item.request_id, item.request_revision) for item in proposals}
    conversations, requests = [], []
    for conversation, travel in items:
        fields = TripFields.model_validate(travel.fields) if travel else None
        status = "Новый диалог"
        if travel:
            has_proposal = (travel.id, travel.revision) in proposed or (travel.id, None) in proposed
            status = request_status(travel, fields, has_proposal)
        date = record_date(conversation.created_on, (travel.updated_at if travel else None) or conversation.created_at)
        common = dict(owner=user.name, client=conversation.client,
                      destination=fields.route_label if fields else None, source=conversation.source, date=date, status=status)
        if conversation.messages:
            conversations.append(dict(**common, id=conversation.id, message=read_messages(conversation, user.name)[-1]["text"],
                                      request_id=travel.id if travel else None))
        if travel and fields:
            requests.append(dict(**common, id=travel.id, conversation_id=conversation.id, adults=fields.adults,
                                 children=len(fields.children) if fields.children is not None else None,
                                 budget=fields.budget_max, currency=fields.currency,
                                 departure=fields.departure_city, duration=fields.duration_label,
                                 confirmed=travel.confirmed, revision=travel.revision, editable=not travel.closed_at))
    return sorted(conversations, key=lambda row: row["date"], reverse=True), sorted(
        requests, key=lambda row: row["date"], reverse=True), [
        dict(id=item.id, request_id=item.request_id, title=item.title, date=item.created_on.isoformat(), owner=user.name, client=item.client,
             price=item.price, destination=item.title.removeprefix("Предложение · "), downloadable=True)
        for item in proposals
    ]


def search_prerequisites(item: TravelRequest):
    if item.closed_at or not item.confirmed or item.pending_update:
        raise HTTPException(409, "Сохраните параметры заявки перед подбором.")
    fields = TripFields.model_validate(item.fields)
    missing = missing_search(fields)
    if missing:
        raise HTTPException(422, "Уточните параметры поиска: " + ", ".join(missing) + ".")
    return fields


def update_revision(session: Session, key: str, previous_revision: int, **changes):
    result = session.execute(update(TravelRequest)
                             .where(TravelRequest.id == key, TravelRequest.revision == previous_revision,
                                    TravelRequest.closed_at.is_(None))
                             .values(**changes))
    if result.rowcount != 1:
        raise HTTPException(409, "Заявка уже изменилась. Откройте её снова.")


def create_workflow_router(db, current_user, ai: AIProvider) -> APIRouter:
    router = APIRouter(prefix="/api")

    @router.post("/conversations", status_code=201)
    def import_conversation(payload: ConversationImport, user: User = Depends(current_user), session: Session = Depends(db)):
        try:
            key = save_import(session, user, payload)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        session.commit()
        return {"id": key}

    @router.get("/conversations/{key}")
    def get_conversation(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item = find_conversation(session, user, key)
        trip = session.scalar(select(TravelRequest).where(TravelRequest.conversation_id == item.id))
        return {"messages": read_messages(item, user.name), "request_id": trip.id if trip else None,
                "revision": trip.revision if trip else None,
                "pending_start": trip.pending_update["start"] if trip and trip.pending_update else None,
                "editable": not (trip and trip.closed_at), "confirmed": bool(trip and trip.confirmed)}

    @router.delete("/conversations/{key}", status_code=204)
    def delete_conversation(key: str, revision: int | None = None,
                            user: User = Depends(current_user), session: Session = Depends(db)):
        item = find_conversation(session, user, key, lock=True)
        trip = session.scalar(select(TravelRequest).where(TravelRequest.conversation_id == key).with_for_update())
        if revision != (trip.revision if trip else None):
            raise HTTPException(409, "Диалог изменился. Откройте его заново.")
        if trip is None:
            session.delete(item)
        else:
            # Keep only the parent and client label required for the retained request.
            item.messages = []
            item.import_key = None
            if trip.pending_update:
                trip.pending_update = None
                trip.revision += 1
        session.commit()
        return Response(status_code=204)

    @router.delete("/requests/{key}", status_code=204)
    def delete_request(key: str, revision: int, delete_conversation: bool = False,
                       user: User = Depends(current_user), session: Session = Depends(db)):
        trip, item = find_request(session, user, key, lock=True)
        if trip.revision != revision:
            raise HTTPException(409, "Заявка изменилась. Откройте её заново.")
        session.execute(update(Proposal).where(Proposal.request_id == key, Proposal.owner_id == user.id)
                        .values(request_id=None))
        removed = session.execute(delete(TravelRequest).where(TravelRequest.id == key, TravelRequest.revision == revision))
        if removed.rowcount != 1:
            raise HTTPException(409, "Заявка изменилась. Откройте её заново.")
        if delete_conversation or not item.messages:
            session.delete(item)
        session.commit()
        return Response(status_code=204)

    @router.post("/requests/{key}/messages")
    def append_messages(key: str, payload: FollowUp, user: User = Depends(current_user), session: Session = Depends(db)):
        trip, item = find_request(session, user, key)
        if trip.closed_at or trip.revision != payload.revision:
            raise HTTPException(409, "Заявка закрыта или изменилась. Откройте её снова.")
        try:
            messages = extend_transcript(item, user.name, payload)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        start = trip.pending_update["start"] if trip.pending_update else len(read_messages(item, user.name))
        update_revision(session, key, payload.revision, revision=payload.revision + 1,
                        pending_update={"start": start}, updated_at=stamp(), searched_at=None)
        item.messages = messages
        session.commit()
        return {"id": key, "revision": payload.revision + 1}

    @router.post("/conversations/{key}/analyze")
    def analyze_conversation(key: str, retry_key: UUID | None = Header(default=None, alias="Idempotency-Key"),
                             follow_up_revision: int | None = None,
                             user: User = Depends(current_user), session: Session = Depends(db)):
        item = find_conversation(session, user, key)
        op_id = operation_id(user, "ai", retry_key)
        digest = fingerprint(key if follow_up_revision is None else [key, follow_up_revision])
        replay = saved_operation(session, op_id, digest)
        if replay:
            return replay_analysis(session, key, replay)
        if ai.name == "unavailable":
            raise HTTPException(503, "Добавьте API-ключ OpenAI в настройках запуска, чтобы анализировать переписки.")
        check_quota(session, user, "ai")
        existing = session.scalar(select(TravelRequest).where(TravelRequest.conversation_id == key))
        pending = existing.pending_update if existing else None
        if follow_up_revision is not None and (not pending or existing.revision != follow_up_revision):
            raise HTTPException(409, "Откройте актуальную версию заявки.")
        if pending and (follow_up_revision is None or "changes" in pending):
            raise HTTPException(409, "Проверьте дополнение в карточке заявки.")
        if not item.messages or (existing and (existing.closed_at or (existing.confirmed and not pending))):
            raise HTTPException(409, "Заявка уже сохранена. Измените параметры в карточке.")
        revision = existing.revision if existing else None
        record_id = existing.id if existing else str(uuid4())
        client = item.client
        messages = read_messages(item, user.name)
        context = {"client": client, "manager": user.name}
        if pending:
            context["previous_messages"] = messages[:pending["start"]]
            messages = messages[pending["start"]:]
            context["current_fields"] = TripFields.model_validate(existing.fields).model_dump(mode="json")
        text = json.dumps({**context, "messages": messages}, ensure_ascii=False)
        session.rollback()
        started = perf_counter()
        try:
            result = reconcile_analysis(ai.analyze(text), messages, client)
        except AIUnavailable as error:
            raise HTTPException(502, str(error)) from error
        duration = int((perf_counter() - started) * 1000)
        replay = debit(session, user, "ai", record_id, op_id, digest, duration)
        if replay:
            return replay_analysis(session, key, replay)
        fields = result.model_dump(mode="json", include=set(TripFields.model_fields))
        if pending:
            changes = {name: fields[name] for name in result.changed_fields
                       if fields[name] != context["current_fields"][name]}
            update_revision(session, record_id, revision, revision=revision + 1, updated_at=stamp(),
                            pending_update={**pending, "changes": changes, "questions": result.questions})
            session.commit()
            return {"id": record_id, "provider": ai.name}
        values = dict(fields=fields, ai_fields=fields,
                      missing_fields=result.missing_fields, questions=result.questions, provider=ai.name,
                      updated_at=stamp())
        if revision is None:
            find_conversation(session, user, key, lock=True)
            if session.scalar(select(TravelRequest.id).where(TravelRequest.conversation_id == key)):
                raise HTTPException(409, "Переписка уже проанализирована. Откройте заявку.")
            session.add(TravelRequest(id=record_id, conversation_id=key, confirmed=False, revision=1, **values))
        else:
            update_revision(session, record_id, revision, revision=revision + 1, **values)
        session.commit()
        logger.info("tourmate_analysis duration_ms=%d provider=%s", duration, ai.name)
        return {"id": record_id, "provider": ai.name}

    @router.get("/requests/{key}")
    def get_request(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item, conversation = find_request(session, user, key)
        return request_details(item, conversation)

    @router.put("/requests/{key}")
    def confirm_request(payload: ConfirmRequest, key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item, _ = find_request(session, user, key)
        fields = payload.fields.model_dump(mode="json")
        before = TripFields.model_validate(item.fields).model_dump(mode="json")
        updates = sum(before[field] != value for field, value in fields.items())
        provenance = {}
        if item.pending_update:
            proposed = item.pending_update.get("changes", {})
            accepted = {field: value for field, value in proposed.items() if fields[field] == value}
            provenance = {"ai_fields": {**(item.ai_fields or before), **accepted},
                          "questions": item.pending_update.get("questions", [])}
        update_revision(session, key, payload.revision, fields=fields,
                        pending_update=None, **provenance,
                        missing_fields=[name for name, value in fields.items() if value is None],
                        confirmed=True, searched_at=None, updated_at=stamp(), revision=payload.revision + 1)
        session.commit()
        logger.info("tourmate_request_saved corrected_fields=%d", updates)
        return {"id": key}

    @router.post("/requests/{key}/tours")
    def find_tours(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item, _ = find_request(session, user, key)
        if user.plan == "Basic":
            raise HTTPException(403, "Подбор туров доступен начиная с тарифа Pro.")
        fields = search_prerequisites(item)
        tours = catalog.search(fields)
        if tours and not item.searched_at:
            now = stamp()
            update_revision(session, key, item.revision, searched_at=now, updated_at=now)
            session.commit()
        return {"tours": tours, "manual_checks": restriction_checks(fields)[1],
                "empty_reason": None if tours else catalog.empty_reason(fields)}

    @router.post("/requests/{key}/close")
    def close_request(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item, _ = find_request(session, user, key)
        if not item.closed_at:
            if item.pending_update:
                raise HTTPException(409, "Сначала проверьте новые сообщения и сохраните заявку.")
            now = stamp()
            update_revision(session, key, item.revision, revision=item.revision + 1, closed_at=now, updated_at=now)
            session.commit()
        return {"id": key}

    @router.post("/requests/{key}/proposals", status_code=201)
    def create_proposal(payload: ProposalCreate, key: str,
                        retry_key: UUID | None = Header(default=None, alias="Idempotency-Key"),
                        user: User = Depends(current_user), session: Session = Depends(db)):
        item, conversation = find_request(session, user, key)
        op_id, digest = operation_id(user, "pdf", retry_key), fingerprint([key, payload.model_dump(
            exclude=set() if payload.checked_restrictions else {"checked_restrictions"})])
        replay = saved_operation(session, op_id, digest)
        if replay:
            return {"id": replay}
        check_quota(session, user, "pdf")
        if item.revision != payload.revision:
            raise HTTPException(409, "Откройте актуальную версию заявки.")
        fields = search_prerequisites(item)
        checks = restriction_checks(fields)[1]
        if checks and set(payload.checked_restrictions) != set(checks):
            raise HTTPException(422, "Перед выпуском КП подтвердите проверку условий для выбранных туров: "
                                + ", ".join(checks) + ".")
        eligible = {tour["id"]: tour for tour in catalog.search(fields)}
        if not set(payload.tour_ids) <= eligible.keys():
            raise HTTPException(422, "Один из туров не соответствует сохранённым условиям заявки.")
        tours = [eligible[tour_id] for tour_id in payload.tour_ids]
        agency = session.get(Agency, user.agency_id)
        title = f"Предложение · {fields.route_label}"[:200]
        client, manager = conversation.client, {"name": user.name, "email": user.email}
        agency_info = {"name": agency.name, "phone": agency.phone}
        day, key_pdf = current_date(), str(uuid4())
        created_at = conversation.created_at
        session.rollback()
        started = perf_counter()
        try:
            pdf = render_proposal(title=title, client=client, agency=agency_info, manager=manager,
                                  fields=fields, tours=tours, comment=payload.comment, created_on=day)
        except Exception as error:
            logger.warning("tourmate_pdf_failed error_type=%s", type(error).__name__)
            raise HTTPException(500, "Не удалось сформировать PDF. Попробуйте ещё раз.") from error
        duration = int((perf_counter() - started) * 1000)
        replay = debit(session, user, "pdf", key_pdf, op_id, digest, duration)
        if replay:
            return {"id": replay}
        update_revision(session, key, payload.revision, updated_at=stamp())
        session.add(Proposal(id=key_pdf, owner_id=user.id, client=client, request_id=key, request_revision=payload.revision,
                             created_at=stamp(), created_on=day, tour_ids=payload.tour_ids,
                             title=title, comment=payload.comment, price=min(tour["price"] for tour in tours), pdf=pdf))
        session.commit()
        elapsed = max(0, stamp() - created_at) if created_at is not None else None
        logger.info("tourmate_proposal duration_ms=%d elapsed_ms=%s", duration, elapsed)
        return {"id": key_pdf}

    @router.get("/proposals/{key}/pdf")
    def get_pdf(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        proposal = session.scalar(select(Proposal).where(Proposal.id == key, Proposal.owner_id == user.id))
        if proposal is None:
            raise HTTPException(404, "Предложение недоступно.")
        return Response(proposal.pdf, media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="tourmate-{proposal.id}.pdf"',
                                 "X-Content-Type-Options": "nosniff"})

    return router
