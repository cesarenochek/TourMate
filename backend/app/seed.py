from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from .config import Settings
from .db import make_engine
from .models import Agency, User

DEMO_PASSWORD = "TourmateDemo!"
DEMO_MANAGER_ID = 1
DEMO_EMAIL = "manager@hse.travel"
LEGACY_DEMO_IDS = {2, 3, 4}



def seed_demo(session: Session):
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
        session.add(User(id=DEMO_MANAGER_ID, agency_id=1, name="Юлий Колчанов", email=DEMO_EMAIL,
                         role="manager", plan="Pro", password_hash=PasswordHash.recommended().hash(DEMO_PASSWORD),
                         is_demo=True))
    elif user.is_demo and user.agency_id == 1:
        user.name = "Юлий Колчанов"
        user.email = DEMO_EMAIL
        user.role = "manager"
        user.plan = "Pro"
    session.commit()


if __name__ == "__main__":
    settings = Settings.from_env()
    if settings.demo_mode:
        with Session(make_engine(settings.database_url)) as session:
            seed_demo(session)
