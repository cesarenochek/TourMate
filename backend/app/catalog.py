"""Тестовые предложения с явными датами, ценами и характеристиками."""

from .travel_schema import TripFields

TOURS = (
    {"id": 301, "departure_city": "Москва", "features": ["пляж рядом", "бассейн", "детский клуб"], "country": "Турция", "resort": "Белек", "hotel": "Pine Bay Resort",
     "stars": 5, "nights": 7, "meal": "Всё включено", "price": 186000,
     "date_from": "2027-06-15", "date_to": "2027-06-22", "capacity": 4, "photo": "pine-bay.webp",
     "description": "Семейный отель у пляжа с бассейном и детским клубом."},
    {"id": 302, "departure_city": "Москва", "features": ["пляж рядом", "бассейн"], "country": "ОАЭ", "resort": "Дубай", "hotel": "Dune & Marina",
     "stars": 4, "nights": 7, "meal": "Завтрак", "price": 198000,
     "date_from": "2027-07-07", "date_to": "2027-07-14", "capacity": 3, "photo": "dune-marina.webp",
     "description": "Отель у набережной с бассейном и удобным доступом к пляжу."},
    {"id": 303, "departure_city": "Москва", "features": ["пляж рядом", "трансфер"], "country": "Мальдивы", "resort": "Северный Мале", "hotel": "Lagoon House",
     "stars": 5, "nights": 8, "meal": "Полупансион", "price": 395000,
     "date_from": "2027-06-14", "date_to": "2027-06-22", "capacity": 2, "photo": "lagoon-house.webp",
     "description": "Виллы у лагуны, риф для снорклинга и трансфер на катере."},
    {"id": 304, "departure_city": "Санкт-Петербург", "features": ["пляж рядом", "бассейн", "пологий вход"], "country": "Египет", "resort": "Шарм-эш-Шейх", "hotel": "Coral Sand",
     "stars": 4, "nights": 7, "meal": "Всё включено", "price": 162000,
     "date_from": "2027-06-16", "date_to": "2027-06-23", "capacity": 4, "photo": "coral-sand.webp",
     "description": "Курорт с пологим входом в море и отдельной зоной для детей."},
    {"id": 305, "departure_city": "Москва", "features": ["пляж рядом", "бассейн", "детский бассейн"], "country": "Турция", "resort": "Сиде", "hotel": "Azure Dunes",
     "stars": 5, "nights": 7, "meal": "Всё включено", "price": 209000,
     "date_from": "2027-06-15", "date_to": "2027-06-22", "capacity": 4, "photo": "azure-dunes.webp",
     "description": "Курорт на берегу с тихим семейным бассейном, садом и песчаным пляжем."},
)



def normalize(value: str) -> str:
    return value.strip().casefold().replace("ё", "е")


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
        required = {normalize(feature) for feature in fields.required_features or []}
        preferred = {normalize(feature) for feature in fields.preferred_features or []}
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
