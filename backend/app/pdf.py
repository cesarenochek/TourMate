from base64 import b64encode
from datetime import date
from pathlib import Path

from jinja2 import Environment, PackageLoader, select_autoescape

from .travel_schema import TripFields

BRAND_MARK = b64encode(Path(__file__).with_name("tourmate-mark.webp").read_bytes()).decode("ascii")
TOUR_PHOTOS = Path(__file__).with_name("tour_photos")

TEMPLATE = Environment(
    loader=PackageLoader("app", "templates"), autoescape=select_autoescape(("html",)),
).get_template("proposal.html")


def money(value: int) -> str:
    return f"{value:,}".replace(",", " ") + " ₽"


def render_proposal(*, title, client, agency, manager, fields: TripFields, tours, comment, created_on) -> bytes:
    from weasyprint import HTML

    def date_label(value):
        return value.strftime("%d.%m.%Y") if value else "Уточняется"

    party = [f"Взрослых: {fields.adults}" if fields.adults is not None else "Состав уточняется"]
    if fields.children is not None:
        party.append(f"детей: {len(fields.children)}")
    travel_period = (f"{date_label(fields.date_from)} — {date_label(fields.date_to)}"
                     if fields.date_from or fields.date_to else "Уточняется")
    budgets = [f"{value:,}".replace(",", " ") for value in (fields.budget_min, fields.budget_max)
               if value is not None]
    trip = [
        ("Направление", fields.destination or "Уточняется"),
        ("Вылет", fields.departure_city or "Уточняется"),
        ("Даты", travel_period),
        ("Туристы", ", ".join(party)),
        ("Питание", fields.meal_type or "Уточняется"),
        ("Продолжительность", f"{fields.duration} ноч." if fields.duration else "Уточняется"),
    ]
    if budgets:
        if len(budgets) == 1:
            budgets[0] = ("от " if fields.budget_min is not None else "до ") + budgets[0]
        currency = "₽" if fields.currency == "RUB" else fields.currency
        trip.append(("Бюджет", " — ".join(budgets) + (f" {currency}" if currency else "")))
    if fields.hotel_preferences:
        trip.append(("Отель", fields.hotel_preferences))
    offers = []
    for tour in tours:
        photo = TOUR_PHOTOS / Path(tour["photo"]).name
        image = b64encode(photo.read_bytes()).decode("ascii") if photo.is_file() else None
        dates = " — ".join(date_label(date.fromisoformat(tour[key])) for key in ("date_from", "date_to"))
        offers.append({**tour, "image": image, "dates": dates})
    content = TEMPLATE.render(
        brand=BRAND_MARK, title=title, client=client, agency=agency, manager=manager, trip=trip,
        tours=offers, comment=comment, created_on=date_label(created_on), money=money,
    )
    return HTML(string=content).write_pdf()
