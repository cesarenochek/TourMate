from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from .config import Settings
from .db import make_engine
from .models import Agency, User

DEMO_PASSWORD = "TourmateDemo!"
DEMO_USERS = (
    (1, 1, "Анна Волкова", "manager@tourmate.test", "manager", "Pro"),
    (2, 1, "Мария Соколова", "admin@tourmate.test", "admin", "Pro"),
    (3, 1, "Илья Орлов", "ilya@tourmate.test", "manager", "Basic"),
    (4, 2, "Ольга Миронова", "olga@tourmate.test", "manager", "Pro"),
)


def seed_demo(session: Session):
    if session.get(Agency, 1) is None:
        session.add(Agency(id=1, name="Атлас Тревел", email="hello@atlas.test", phone="+7 495 000-01-00"))
    if session.get(Agency, 2) is None:
        session.add(Agency(id=2, name="Северный Ветер", email="hello@sever.test", phone="+7 812 000-02-00"))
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
