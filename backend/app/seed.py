import argparse
from hashlib import sha256
from pathlib import Path

from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import Settings
from .conversation_import import TIME_PREFIX, save_import
from .db import make_engine
from .travel_schema import ConversationImport
from .models import Agency, Conversation, TravelRequest, User

DEMO_PASSWORD = "TourmateDemo!"
DEMO_MANAGER_ID = 1
DEMO_EMAIL = "manager@hse.travel"
LEGACY_DEMO_IDS = {2, 3, 4}
MATERIALS = Path(__file__).resolve().parents[1] / "tests" / "materials"


def reset_conversations(session: Session, user: User):
    """Clear demo chat text only. Keep the parent row needed by existing requests and PDFs."""
    rows = session.execute(select(Conversation, TravelRequest).outerjoin(TravelRequest)
                           .where(Conversation.owner_id == user.id)).all()
    for conversation, trip in rows:
        if trip is None:
            session.delete(conversation)
        else:
            conversation.messages = []
            conversation.import_key = None
            if trip.pending_update:
                trip.pending_update = None
                trip.revision += 1
    session.flush()


def seed_demo(session: Session, *, seed_conversations: bool = True, reset: bool = False):
    agency = session.get(Agency, 1)
    if agency is None:
        session.add(Agency(id=1, name="НИУ ВШЭ - Travel", email="hello@hse.travel", phone=""))
    elif agency.email in {"hello@atlas.test", "hello@hse.travel"}:
        agency.name = "НИУ ВШЭ - Travel"
        agency.email = "hello@hse.travel"
        if agency.phone == "+7 495 000-01-00":
            agency.phone = ""
    session.flush()
    user = session.get(User, DEMO_MANAGER_ID)
    if user is None:
        user = User(id=DEMO_MANAGER_ID, agency_id=1, name="Юлий Колчанов", email=DEMO_EMAIL,
                    role="manager", plan="Pro", password_hash=PasswordHash.recommended().hash(DEMO_PASSWORD),
                    is_demo=True)
        session.add(user)
    elif user.is_demo and user.agency_id == 1:
        user.name = "Юлий Колчанов"
        user.email = DEMO_EMAIL
        user.role = "manager"
        user.plan = "Pro"
    if reset and user.is_demo and user.agency_id == 1:
        reset_conversations(session, user)
        user.demo_seed_digest = None
    if seed_conversations and user.is_demo and user.agency_id == 1:
        samples = [(MATERIALS / name).read_text(encoding="utf-8")
                   for name in ("incomplete.txt", "changed.txt", "full.txt")]
        digest = sha256("\0".join(samples).encode()).hexdigest()
        # A normal restart must not recreate examples removed by the manager.
        if digest != user.demo_seed_digest:
            session.flush()
            for content in samples:
                client = TIME_PREFIX.sub("", content).partition(":")[0].strip()
                save_import(session, user, ConversationImport(client=client, source="TXT", content=content))
            user.demo_seed_digest = digest
    session.commit()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset-conversations", action="store_true",
                        help="Удалить сообщения демоаккаунта и заново загрузить включённые примеры.")
    args = parser.parse_args()
    settings = Settings.from_env()
    if settings.demo_mode:
        with Session(make_engine(settings.database_url)) as session:
            seed_demo(session, seed_conversations=settings.seed_conversations, reset=args.reset_conversations)
