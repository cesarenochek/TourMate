from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session, defer

from .ai import AIProvider, AIUnavailable
from .conversation_import import parse_import
from .demo import TOURS
from .models import Agency, Conversation, Proposal, TravelRequest, User
from .pdf import render_proposal
from .travel_schema import ConfirmRequest, ConversationImport, ProposalCreate, TripFields
from .usage import check_quota, current_date, debit


def conversation_scope(query, user: User, *, write: bool = False):
    query = query.join(User, User.id == Conversation.owner_id).where(User.agency_id == user.agency_id)
    if write or user.role != "admin":
        query = query.where(User.id == user.id)
    return query


def find_conversation(session: Session, user: User, key: str, *, write: bool = False):
    query = conversation_scope(select(Conversation).where(Conversation.id == key), user, write=write)
    conversation = session.scalar(query)
    if conversation is None:
        raise HTTPException(404, "Диалог недоступен.")
    return conversation


def find_request(session: Session, user: User, key: str, *, write: bool = False):
    query = (select(TravelRequest, Conversation).join(Conversation)
             .where(TravelRequest.id == key))
    row = session.execute(conversation_scope(query, user, write=write)).one_or_none()
    if row is None:
        raise HTTPException(404, "Заявка недоступна.")
    return row


def request_details(item: TravelRequest, conversation: Conversation, user: User) -> dict:
    return {"id": item.id, "client": conversation.client, "conversation_id": conversation.id,
            "fields": item.fields, "missing_fields": item.missing_fields, "questions": item.questions,
            "provider": item.provider, "confirmed": item.confirmed, "revision": item.revision,
            "editable": conversation.owner_id == user.id}


def list_records(session: Session, user: User) -> tuple[list[dict], list[dict], list[dict]]:
    items = session.execute(conversation_scope(
        select(Conversation, TravelRequest, User.name)
        .outerjoin(TravelRequest, TravelRequest.conversation_id == Conversation.id)
        .order_by(Conversation.created_on.desc(), Conversation.id), user))
    proposals = session.execute(conversation_scope(
        select(Proposal, Conversation, User.name).options(defer(Proposal.pdf))
        .join(TravelRequest, TravelRequest.id == Proposal.request_id)
        .join(Conversation, Conversation.id == TravelRequest.conversation_id)
        .order_by(Proposal.created_on.desc(), Proposal.id), user)).all()
    proposed = {item.request_id for item, _, _ in proposals}
    conversations, requests = [], []
    for conversation, travel, owner in items:
        fields = travel.fields if travel else {}
        status = "Готово КП" if travel and travel.id in proposed else "В работе" if travel else "Новый"
        common = dict(owner=owner, client=conversation.client,
                      destination=fields.get("destination") or "Уточняется",
                      source=conversation.source, date=conversation.created_on.isoformat(), status=status,
                      editable=conversation.owner_id == user.id)
        conversations.append(dict(**common, id=conversation.id, message=conversation.messages[-1]["text"],
                                  request_id=travel.id if travel else None))
        if travel:
            children = fields.get("children")
            duration = fields.get("duration")
            requests.append(dict(**common, id=travel.id, conversation_id=conversation.id, adults=fields.get("adults"),
                                 children=len(children) if children is not None else None,
                                 budget=fields.get("budget_max"), currency=fields.get("currency"),
                                 departure=fields.get("departure_city"), duration=f"{duration} ноч." if duration else None,
                                 confirmed=travel.confirmed))
    return conversations, requests, [
        dict(id=item.id, title=item.title, date=item.created_on.isoformat(), owner=owner, client=conversation.client,
             price=item.price, destination=item.title.removeprefix("Предложение · "), downloadable=True)
        for item, conversation, owner in proposals
    ]


def create_workflow_router(db, current_user, ai: AIProvider) -> APIRouter:
    router = APIRouter(prefix="/api")

    @router.post("/conversations", status_code=201)
    def import_conversation(payload: ConversationImport, user: User = Depends(current_user), session: Session = Depends(db)):
        try:
            client, messages = parse_import(payload)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        item = Conversation(id=str(uuid4()), owner_id=user.id, client=client, source=payload.source,
                            messages=messages, created_on=current_date())
        session.add(item)
        session.commit()
        return {"id": item.id}

    @router.get("/conversations/{key}")
    def get_conversation(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item = find_conversation(session, user, key)
        trip = session.scalar(select(TravelRequest).where(TravelRequest.conversation_id == item.id))
        return {"messages": item.messages, "request_id": trip.id if trip else None,
                "editable": item.owner_id == user.id, "confirmed": bool(trip and trip.confirmed)}

    @router.post("/conversations/{key}/analyze")
    def analyze_conversation(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item = find_conversation(session, user, key, write=True)
        check_quota(session, user, "ai")
        existing = session.scalar(select(TravelRequest).where(TravelRequest.conversation_id == key))
        if existing and existing.confirmed:
            raise HTTPException(409, "Заявка уже подтверждена. Измените параметры в карточке.")
        revision = existing.revision if existing else None
        record_id = existing.id if existing else str(uuid4())
        text = "\n".join(f"{message['author'] or 'Собеседник'}: {message['text']}" for message in item.messages)
        session.rollback()
        try:
            result = ai.analyze(text)
        except AIUnavailable as error:
            raise HTTPException(502, str(error)) from error
        debit(session, user, "ai", record_id)
        updated = session.scalar(select(TravelRequest).where(TravelRequest.conversation_id == key))
        if (updated.revision if updated else None) != revision:
            raise HTTPException(409, "Заявка изменилась во время анализа. Откройте её снова.")
        if updated is None:
            updated = TravelRequest(id=record_id, conversation_id=key, confirmed=False, revision=0)
            session.add(updated)
        updated.fields = result.model_dump(mode="json", exclude={"missing_fields", "questions"})
        updated.missing_fields = result.missing_fields
        updated.questions = result.questions
        updated.provider = ai.name
        updated.revision += 1
        session.commit()
        return {"id": record_id, "provider": ai.name}

    @router.get("/requests/{key}")
    def get_request(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item, conversation = find_request(session, user, key)
        return request_details(item, conversation, user)

    @router.put("/requests/{key}")
    def confirm_request(payload: ConfirmRequest, key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item, _ = find_request(session, user, key, write=True)
        fields = payload.fields.model_dump(mode="json")
        if not fields["destination"]:
            raise HTTPException(422, "Укажите направление поездки.")
        still_missing = [name for name, value in fields.items() if value is None]
        updated = session.execute(update(TravelRequest)
                                  .where(TravelRequest.id == item.id, TravelRequest.revision == payload.revision)
                                  .values(fields=fields, missing_fields=still_missing, questions=[],
                                          confirmed=True, revision=payload.revision + 1))
        if updated.rowcount != 1:
            raise HTTPException(409, "Заявка уже изменилась. Откройте её снова.")
        session.commit()
        return {"id": key}

    @router.post("/requests/{key}/proposals", status_code=201)
    def create_proposal(payload: ProposalCreate, key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        item, conversation = find_request(session, user, key, write=True)
        check_quota(session, user, "pdf")
        if not item.confirmed or item.revision != payload.revision:
            raise HTTPException(409, "Откройте актуальную версию и подтвердите параметры заявки.")
        catalog = {tour["id"]: tour for tour in TOURS}
        try:
            tours = [catalog[tour_id] for tour_id in payload.tour_ids]
        except KeyError as error:
            raise HTTPException(422, "В каталоге нет одного из выбранных туров.") from error
        fields = TripFields.model_validate(item.fields)
        agency = session.get(Agency, user.agency_id)
        title = f"Предложение · {fields.destination}"
        client, manager = conversation.client, {"name": user.name, "email": user.email}
        agency_info = {"name": agency.name, "phone": agency.phone}
        day, key_pdf = current_date(), str(uuid4())
        session.rollback()
        try:
            pdf = render_proposal(title=title, client=client, agency=agency_info, manager=manager,
                                  fields=fields, tours=tours, comment=payload.comment, created_on=day)
        except Exception as error:
            raise HTTPException(500, "Не удалось сформировать PDF. Попробуйте ещё раз.") from error
        debit(session, user, "pdf", key_pdf)
        reserved = session.execute(update(TravelRequest)
                                   .where(TravelRequest.id == key, TravelRequest.revision == payload.revision)
                                   .values(revision=payload.revision))
        if reserved.rowcount != 1:
            raise HTTPException(409, "Заявка изменилась во время генерации. Откройте её снова.")
        session.add(Proposal(id=key_pdf, request_id=key, created_on=day, tour_ids=payload.tour_ids,
                             title=title, comment=payload.comment, price=min(tour["price"] for tour in tours), pdf=pdf))
        session.commit()
        return {"id": key_pdf}

    @router.get("/proposals/{key}/pdf")
    def get_pdf(key: str, user: User = Depends(current_user), session: Session = Depends(db)):
        proposal = session.scalar(conversation_scope(
            select(Proposal).join(TravelRequest).join(Conversation).where(Proposal.id == key), user))
        if proposal is None:
            raise HTTPException(404, "Предложение недоступно.")
        return Response(proposal.pdf, media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="tourmate-{proposal.id}.pdf"',
                                 "X-Content-Type-Options": "nosniff"})

    return router
