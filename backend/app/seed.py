from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from .config import Settings
from .db import make_engine
from .models import Agency, User

DEMO_PASSWORD = "TourmateDemo!"
DEMO_USERS = (
    (1, 1, "Юлий Колчанов", "manager@hse.travel", "manager", "Pro"),
    (2, 1, "Юлий Колчанов", "admin@hse.travel", "admin", "Pro"),
    (3, 1, "Юлий Колчанов", "juliy@hse.travel", "manager", "Basic"),
    (4, 2, "Юлий Колчанов", "juliy@hse.tours", "manager", "Pro"),
)


def seed_demo(session: Session):
    if session.get(Agency, 1) is None:
        session.add(Agency(id=1, name="НИУ ВШЭ - Travel", email="hello@hse.travel", phone="+7 495 000-01-00"))
    if session.get(Agency, 2) is None:
        session.add(Agency(id=2, name="НИУ ВШЭ - Tours", email="hello@hse.tours", phone="+7 812 000-02-00"))
    session.flush()
    password_hasher = PasswordHash.recommended()
    for user_id, agency_id, name, email, role, plan in DEMO_USERS:
        if session.get(User, user_id) is None:
            session.add(User(
                id=user_id, agency_id=agency_id, name=name, email=email, role=role,
                plan=plan, password_hash=password_hasher.hash(DEMO_PASSWORD), is_demo=True,
            ))
    session.commit()


if __name__ == "__main__":
    settings = Settings.from_env()
    if settings.demo_mode:
        with Session(make_engine(settings.database_url)) as session:
            seed_demo(session)
