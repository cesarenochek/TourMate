"""Тестовые предложения с явными датами, ценами и характеристиками."""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import get_args

from .travel_schema import Feature, TripFields


@dataclass(frozen=True)
class Hotel:
    country: str
    resort: str
    name: str
    stars: int
    photo: str
    features: tuple[Feature, ...]
    description: str

    def tour(self, key: int, departure: str, start: str, nights: int, capacity: int, price: int,
             meal: str = "Всё включено") -> dict:
        end = date.fromisoformat(start) + timedelta(days=nights)
        return dict(id=key, departure_city=departure, features=list(self.features), country=self.country,
                    resort=self.resort, hotel=self.name, stars=self.stars, photo=self.photo,
                    description=self.description, nights=nights, meal=meal, price=price,
                    date_from=start, date_to=end.isoformat(), capacity=capacity)


pine = Hotel("Турция", "Белек", "Pine Bay Resort", 5, "pine-bay.webp",
             ("пляж рядом", "бассейн", "детский клуб"), "Семейный отель у пляжа с бассейном и детским клубом.")
dune = Hotel("ОАЭ", "Дубай", "Dune & Marina", 4, "dune-marina.webp",
             ("пляж рядом", "бассейн"), "Отель у набережной с бассейном и удобным доступом к пляжу.")
lagoon = Hotel("Мальдивы", "Северный Мале", "Lagoon House", 5, "lagoon-house.webp",
               ("пляж рядом", "трансфер"), "Виллы у лагуны, риф для снорклинга и трансфер на катере.")
coral = Hotel("Египет", "Шарм-эш-Шейх", "Coral Sand", 4, "coral-sand.webp",
              ("пляж рядом", "бассейн", "пологий вход"), "Курорт с пологим входом в море и отдельной зоной для детей.")
azure = Hotel("Турция", "Сиде", "Azure Dunes", 5, "azure-dunes.webp",
              ("пляж рядом", "бассейн", "детский бассейн"), "Курорт на берегу с тихим семейным бассейном, садом и песчаным пляжем.")
palm = Hotel("Египет", "Хургада", "Palm Cove", 5, "azure-dunes.webp",
             ("пляж рядом", "бассейн", "детский клуб", "пологий вход", "детский бассейн", "трансфер"),
             "Песчаная бухта с пологим входом. Есть мини-клуб и горки в детском бассейне.")
shore = Hotel("ОАЭ", "Рас-эль-Хайма", "Amber Shore", 5, "coral-sand.webp",
              ("пляж рядом", "бассейн", "пологий вход", "детский клуб", "трансфер"),
              "Семейные номера, песчаный пляж с пологим входом и детский клуб с мастерскими.")
garden = Hotel("Турция", "Кемер", "Citrus Garden", 4, "pine-bay.webp",
               ("бассейн", "трансфер"), "Небольшой отель в апельсиновой роще с бассейном и шаттлом на пляж.")
island = Hotel("Таиланд", "Пхукет", "Andaman Breeze", 4, "pine-bay.webp",
               ("пляж рядом", "бассейн", "трансфер"), "Бунгало в тропическом саду рядом с пляжем Ката.")
bay = Hotel("Вьетнам", "Нячанг", "Lotus Bay", 5, "dune-marina.webp",
            ("пляж рядом", "бассейн", "детский клуб"), "Номера с видом на залив, рядом набережная и кафе.")
reef = Hotel("Мальдивы", "Ари", "Reef Terrace", 5, "lagoon-house.webp",
             ("пляж рядом", "бассейн", "трансфер"), "Виллы на берегу, дайвинг-центр и трансфер на гидросамолёте.")
olive = Hotel("Турция", "Аланья", "Olive Court", 5, "pine-bay.webp",
              ("бассейн", "трансфер"), "Небольшой отель с открытым бассейном и шаттлом до пляжа.")
pearl = Hotel("Египет", "Хургада", "Pearl Sands", 4, "coral-sand.webp",
              ("пляж рядом", "бассейн", "трансфер"), "Отель на первой линии с понтоном и тихим внутренним двором.")
harbour = Hotel("ОАЭ", "Дубай", "Harbour View", 4, "dune-marina.webp",
                ("бассейн", "трансфер"), "Отель в районе марины с обзорной террасой и бассейном на крыше.")
sunny = Hotel("Турция", "Сиде", "Sunny Grove", 5, "azure-dunes.webp",
              ("пляж рядом", "бассейн", "детский бассейн", "пологий вход"),
              "Семейные номера, отдельный детский бассейн и песчаный пляж у отеля.")

# Отель, ID предложения, город, дата вылета, ночи, вместимость, цена за тур в рублях, питание.
TOURS = (
    pine.tour(301, "Москва", "2027-06-15", 7, 4, 186000),
    dune.tour(302, "Москва", "2027-07-07", 7, 3, 198000, "Завтрак"),
    lagoon.tour(303, "Москва", "2027-06-14", 8, 2, 395000, "Полупансион"),
    coral.tour(304, "Санкт-Петербург", "2027-06-16", 7, 4, 162000),
    azure.tour(305, "Москва", "2027-06-15", 7, 4, 209000),
    garden.tour(306, "Москва", "2027-06-15", 7, 2, 158000),
    palm.tour(307, "Москва", "2027-03-20", 7, 4, 243000),
    coral.tour(308, "Москва", "2027-03-21", 8, 4, 216000),
    shore.tour(309, "Москва", "2027-03-20", 7, 4, 279000, "Полупансион"),
    shore.tour(310, "Москва", "2027-03-22", 9, 5, 328000),
    palm.tour(311, "Москва", "2027-03-27", 10, 5, 299000),
    coral.tour(312, "Москва", "2027-04-04", 7, 4, 192000),
    shore.tour(313, "Москва", "2027-04-03", 8, 4, 291000),
    pine.tour(314, "Санкт-Петербург", "2027-05-01", 10, 4, 221000),
    azure.tour(315, "Казань", "2027-05-10", 7, 4, 182000),
    garden.tour(316, "Екатеринбург", "2027-08-01", 10, 3, 173000),
    dune.tour(317, "Казань", "2027-10-10", 7, 2, 151000, "Завтрак"),
    lagoon.tour(318, "Москва", "2027-02-14", 8, 2, 403000, "Полупансион"),
    reef.tour(319, "Москва", "2027-02-14", 9, 2, 462000),
    island.tour(320, "Москва", "2027-01-15", 10, 3, 232000, "Завтрак"),
    island.tour(321, "Новосибирск", "2027-02-10", 12, 4, 267000, "Завтрак"),
    bay.tour(322, "Москва", "2027-03-01", 10, 4, 249000, "Полупансион"),
    bay.tour(323, "Екатеринбург", "2027-04-15", 12, 3, 272000, "Завтрак"),
    palm.tour(324, "Санкт-Петербург", "2027-10-25", 7, 4, 227000),
    pine.tour(325, "Москва", "2027-09-10", 10, 4, 254000),
    olive.tour(326, "Москва", "2027-06-15", 7, 2, 149500),
    pearl.tour(327, "Санкт-Петербург", "2027-06-16", 7, 2, 169000),
    reef.tour(328, "Москва", "2027-06-14", 8, 2, 416000, "Полупансион"),
    harbour.tour(329, "Москва", "2027-07-07", 7, 2, 205000, "Завтрак"),
    sunny.tour(330, "Москва", "2027-06-15", 7, 4, 227000),
    sunny.tour(331, "Москва", "2027-07-07", 7, 4, 214000),
)


def normalize(value: str) -> str:
    return value.strip().casefold().replace("ё", "е")


def restriction_checks(fields: TripFields) -> tuple[set[str], list[str]]:
    """Only exact matches are safe to automate. Keep qualifiers and negations for review."""
    features = set(get_args(Feature))
    required = set(fields.required_features or [])
    manual = {}
    structured = {normalize(value) for value in (fields.meal_type, fields.destination, fields.departure_city) if value}
    for text in fields.restrictions or []:
        key = normalize(text).rstrip(".")
        if key in features:
            required.add(key)
        elif key not in structured:
            manual.setdefault(key, text)
    return required, list(manual.values())


def missing_search(fields: TripFields) -> list[str]:
    needed = [
        label for value, label in [
            (fields.destination, "направление"), (fields.departure_city, "город вылета"),
            (fields.date_from, "начало периода"), (fields.date_to, "конец периода"),
            (fields.adults, "число взрослых"), (fields.children, "состав группы с детьми"),
        ] if value is None
    ]
    if (fields.budget_min is not None or fields.budget_max is not None) and fields.currency != "RUB":
        needed.append("бюджет в рублях для тестового каталога")
    return needed


class CatalogTourProvider:
    def search(self, fields: TripFields) -> list[dict]:
        if missing_search(fields):
            return []
        destinations = {normalize(place) for place in [fields.destination, *(fields.alternative_destinations or [])]}
        required, _ = restriction_checks(fields)
        preferred = set(fields.preferred_features or []) - required
        party = fields.adults + len(fields.children)
        results = []
        for tour in TOURS:
            features = set(tour["features"])
            if not destinations.intersection(normalize(tour[key]) for key in ("country", "resort")):
                continue
            if (normalize(tour["departure_city"]) != normalize(fields.departure_city)
                    or tour["date_from"] < fields.date_from.isoformat()
                    or tour["date_to"] > fields.date_to.isoformat()
                    or tour["capacity"] < party
                    or (fields.duration is not None
                        and not fields.duration <= tour["nights"] <= (fields.duration_max or fields.duration))
                    or (fields.budget_min is not None and tour["price"] < fields.budget_min)
                    or (fields.budget_max is not None and tour["price"] > fields.budget_max)
                    or (fields.meal_type and normalize(fields.meal_type) != normalize(tour["meal"]))
                    or (fields.hotel_category is not None and tour["stars"] != fields.hotel_category)
                    or not required.issubset(features)):
                continue
            matched = sorted(features & preferred)
            results.append({**tour, "matched_preferences": matched})
        return sorted(results, key=lambda offer: (-len(offer["matched_preferences"]), offer["price"]))

    def empty_reason(self, fields: TripFields) -> str:
        # Only diagnose the empty result. Never return offers outside the confirmed budget.
        if fields.date_from and fields.date_to and not any(
            tour["date_from"] >= fields.date_from.isoformat() and tour["date_to"] <= fields.date_to.isoformat()
            for tour in TOURS
        ):
            return "В тестовом каталоге нет туров на этот период. Цены и места у туроператоров не проверялись."
        if fields.budget_max is not None:
            alternatives = self.search(fields.model_copy(update={"budget_max": None}))
            if alternatives:
                minimum = min(offer["price"] for offer in alternatives)
                amount = f"{minimum:,}".replace(",", " ")
                return f"По остальным условиям цены начинаются от {amount} ₽. Это выше бюджета клиента."
        return "Проверьте направление, даты, город вылета, состав группы и обязательные условия."


catalog = CatalogTourProvider()
