from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import User

PLANS = {
    "Basic": {"price": 4900, "ai": 1100, "pdf": 0},
    "Pro": {"price": 7900, "ai": 2200, "pdf": 100},
    "Maximum": {"price": 11900, "ai": 4400, "pdf": 300},
    "Enterprise": {"price": 14900, "ai": None, "pdf": None},
}

# Вымышленные записи для экранов первого этапа.
CONVERSATIONS = (
    (101, 1, "Елена Смирнова", "Турция", "Telegram", "Новый", 0, "Хотим отдохнуть в Турции, двое взрослых и ребёнок. Желательно отель рядом с морем."),
    (102, 1, "Алексей Новиков", "ОАЭ", "Текст", "В работе", 0, "Интересует Дубай на неделю. Вылет из Москвы, хочется отель с завтраком."),
    (103, 1, "Дарья Кузнецова", "Мальдивы", "TXT", "Готово КП", 1, "Подскажите варианты для двоих. Рассматриваем виллу у воды и трансфер."),
    (104, 1, "Ирина Попова", "Египет", "Telegram", "В работе", 1, "Планируем семейный отдых в Шарм-эш-Шейхе. Нужен хороший выход к морю."),
    (105, 1, "Максим Иванов", "Таиланд", "Текст", "Новый", 2, "Хотим на Пхукет на десять дней. Пока сравниваем варианты по бюджету."),
    (106, 1, "Ольга Васильева", "Турция", "TXT", "Готово КП", 4, "Ищем семейный отель с бассейном и питанием всё включено."),
    (107, 3, "Андрей Петров", "Вьетнам", "Текст", "В работе", 1, "Хотим посмотреть отели в Нячанге."),
    (108, 4, "Виктория Ким", "Грузия", "TXT", "Новый", 2, "Интересуют варианты отдыха в Батуми."),
)

REQUESTS = (
    (201, 102, 2, 0, 210000, "Москва", "7 ночей"),
    (202, 103, 2, 0, 420000, "Москва", "8 ночей"),
    (203, 104, 2, 2, 185000, "Санкт-Петербург", "7 ночей"),
    (204, 106, 2, 1, 225000, "Москва", "9 ночей"),
    (205, 107, 2, 0, 240000, "Казань", "10 ночей"),
)

TOURS = (
    {"id": 301, "country": "Турция", "resort": "Белек", "hotel": "Pine Bay Resort", "stars": 5, "nights": 7, "meal": "Всё включено", "price": 186000, "description": "Семейный отель рядом с пляжем, с бассейном и детским клубом."},
    {"id": 302, "country": "ОАЭ", "resort": "Дубай", "hotel": "Dune & Marina", "stars": 4, "nights": 7, "meal": "Завтрак", "price": 198000, "description": "Отель у набережной с бассейном и удобным доступом к пляжу."},
    {"id": 303, "country": "Мальдивы", "resort": "Северный Мале", "hotel": "Lagoon House", "stars": 5, "nights": 8, "meal": "Полупансион", "price": 395000, "description": "Виллы у лагуны, риф для снорклинга и трансфер на катере."},
    {"id": 304, "country": "Египет", "resort": "Шарм-эш-Шейх", "hotel": "Coral Sand", "stars": 4, "nights": 7, "meal": "Всё включено", "price": 162000, "description": "Курорт с пологим входом в море и отдельной зоной для детей."},
)

PROPOSALS = (
    (401, 202, "Отдых на Мальдивах", 395000),
    (402, 204, "Семейный отдых в Турции", 208000),
)


def quota_for(user: User) -> dict:
    plan = PLANS[user.plan]
    ai_used, pdf_used = {1: (32, 4), 2: (0, 0), 3: (17, 0)}.get(user.id, (0, 0))
    return {"plan": user.plan, "price": plan["price"], "ai_limit": plan["ai"],
            "pdf_limit": plan["pdf"], "ai_used": ai_used, "pdf_used": pdf_used}


def workspace(session: Session, user: User) -> dict:
    today = datetime.now(ZoneInfo("Europe/Moscow")).date()
    staff_query = select(User).where(User.agency_id == user.agency_id, User.is_demo.is_(True))
    if user.role != "admin":
        staff_query = staff_query.where(User.id == user.id)
    staff = {member.id: member for member in session.scalars(staff_query)}
    conversations = {}
    for entry in CONVERSATIONS:
        key, owner, client, destination, source, status, days_ago, message = entry
        if owner in staff:
            conversations[key] = dict(
                id=key, owner=staff[owner].name, client=client, destination=destination,
                source=source, status=status, date=(today - timedelta(days=days_ago)).isoformat(),
                message=message,
            )

    requests = {}
    for key, conversation_id, adults, children, budget, departure, duration in REQUESTS:
        if conversation_id in conversations:
            requests[key] = dict(
                **{k: v for k, v in conversations[conversation_id].items() if k != "id"},
                id=key, adults=adults, children=children, budget=budget,
                departure=departure, duration=duration,
            )

    proposals = [
        dict(id=key, title=title, price=price, client=requests[request_id]["client"],
             destination=requests[request_id]["destination"], date=requests[request_id]["date"],
             owner=requests[request_id]["owner"])
        for key, request_id, title, price in PROPOSALS if request_id in requests
    ]
    return {
        "conversations": list(conversations.values()),
        "requests": list(requests.values()),
        "proposals": proposals,
        "tours": list(TOURS) if user.plan != "Basic" else [],
        "quota": quota_for(user),
        "team": [
            {"id": member.id, "name": member.name, "quota": quota_for(member)}
            for member in staff.values() if member.role == "manager"
        ] if user.role == "admin" else [],
        "plans": PLANS,
    }
