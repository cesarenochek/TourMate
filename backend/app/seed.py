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
    for agency_id, name, email, phone, previous_email in (
        (1, "НИУ ВШЭ - Travel", "hello@hse.travel", "+7 495 000-01-00", "hello@atlas.test"),
        (2, "НИУ ВШЭ - Tours", "hello@hse.tours", "+7 812 000-02-00", "hello@sever.test"),
    ):
        agency = session.get(Agency, agency_id)
        if agency is None:
            session.add(Agency(id=agency_id, name=name, email=email, phone=phone))
        elif agency.email == previous_email:
            agency.name = name
            agency.email = email
    session.flush()
    password_hasher = PasswordHash.recommended()
    for user_id, agency_id, name, email, role, plan in DEMO_USERS:
        user = session.get(User, user_id)
        if user is None:
            session.add(User(
                id=user_id, agency_id=agency_id, name=name, email=email, role=role,
                plan=plan, password_hash=password_hasher.hash(DEMO_PASSWORD), is_demo=True,
            ))
        elif user.is_demo and user.agency_id == agency_id:
            user.name = name
            user.email = email
    session.commit()


if __name__ == "__main__":
    settings = Settings.from_env()
    if settings.demo_mode:
        with Session(make_engine(settings.database_url)) as session:
            seed_demo(session)
