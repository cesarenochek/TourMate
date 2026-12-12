from pathlib import Path

from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from .config import Settings
from .conversation_import import save_import
from .db import make_engine
from .travel_schema import ConversationImport
from .models import Agency, User

DEMO_PASSWORD = "TourmateDemo!"
DEMO_MANAGER_ID = 1
DEMO_EMAIL = "manager@hse.travel"
LEGACY_DEMO_IDS = {2, 3, 4}
MATERIALS = Path(__file__).resolve().parents[1] / "tests" / "materials"


def seed_demo(session: Session, *, seed_conversations: bool = True):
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
    if seed_conversations and user.is_demo and user.agency_id == 1:
        session.flush()
        for filename in ("incomplete.txt", "changed.txt", "full.txt"):
            content = (MATERIALS / filename).read_text(encoding="utf-8")
            client = content.partition(":")[0].strip()
            save_import(session, user, ConversationImport(client=client, source="TXT", content=content))
    session.commit()


if __name__ == "__main__":
    settings = Settings.from_env()
    if settings.demo_mode:
        with Session(make_engine(settings.database_url)) as session:
            seed_demo(session, seed_conversations=settings.seed_conversations)
