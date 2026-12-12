import re
from datetime import date

from app.travel_schema import Analysis, TripFields

def matched(text: str, pattern: str) -> str | None:
    result = re.search(pattern, text, re.IGNORECASE)
    return result.group(1).strip() if result else None


class MockAIProvider:
    name = "mock"

    def analyze(self, text: str) -> Analysis:
        fields = dict.fromkeys(TripFields.model_fields)
        for label, pattern in {
            "destination": r"(?:Турци[яию]|Белек)", "departure_city": r"(?:Москв[аы]|Домодедово)",
        }.items():
            if label == "departure_city" and not re.search(r"вылет", text, re.I):
                continue
            if re.search(pattern, text, re.I):
                fields[label] = "Турция" if label == "destination" else "Москва"
        if fields["destination"] is None:
            for country, aliases in {
                "ОАЭ": "ОАЭ|Дуба[йея]", "Египет": "Егип[еа]т|Шарм-эш-Шейх",
                "Мальдивы": "Мальдив", "Таиланд": "Таиланд|Пхукет",
                "Грузия": "Грузи[яию]|Батуми", "Вьетнам": "Вьетнам|Нячанг",
            }.items():
                if re.search(aliases, text, re.I):
                    fields["destination"] = country
                    break
        for label, pattern in {
            "adults": r"(?<!\d)([1-9]\d?)\s*взросл",
            "duration": r"(?<!\d)([1-9]\d{0,2})\s*ноч",
            "budget_min": r"(?:бюджет\s+)?от\s+(\d[\d \u00a0]{0,10})(?=\s+до|\s*₽|\s*руб)",
            "budget_max": r"(?:бюджет\s*(?:до|:|—)?|до)\s+(\d[\d \u00a0]{0,10})(?=\s*(?:₽|руб))",
        }.items():
            value = matched(text, pattern)
            if value:
                number = int("".join(value.split()))
                if (label != "duration" or number <= 365) and number <= 1_000_000_000:
                    fields[label] = number
        if fields["budget_max"] is not None or fields["budget_min"] is not None:
            fields["currency"] = "RUB"
        dates = re.search(r"\bс\s+(\d{4}-\d{2}-\d{2})\s+по\s+(\d{4}-\d{2}-\d{2})\b", text, re.I)
        if not dates:
            june = re.search(r"с (\d+) по (\d+) июня (\d{4})", text)
            if june:
                start, end, year = june.groups()
                fields.update(date_from=date(int(year), 6, int(start)), date_to=date(int(year), 6, int(end)))
        if dates:
            try:
                first, last = map(date.fromisoformat, dates.groups())
                if first <= last:
                    fields.update(date_from=first, date_to=last)
            except ValueError:
                pass
        child_age = matched(text, r"(?:реб[её]н(?:ок|ку|ка))\s*(?:—|:)?\s*(\d{1,2})\s*(?:лет|год)")
        if child_age and int(child_age) < 18:
            fields["children"] = [int(child_age)]
        elif re.search("без детей", text, re.I):
            fields["children"] = []
        for term, label in (("вс[её] включено", "Всё включено"), ("завтрак", "Завтрак"), ("полупансион", "Полупансион")):
            if re.search(term, text, re.I):
                fields["meal_type"] = label
                break
        prefs = matched(text, r"пожелания(?: к отелю)?\s*:\s*([^\n.]+)")
        if prefs:
            fields["hotel_preferences"] = prefs[:1000]
        if fields["budget_min"] is not None and fields["budget_max"] is not None and fields["budget_min"] > fields["budget_max"]:
            fields["budget_min"] = None
        prompts = {
            "destination": "Какое направление рассматриваете?",
            "departure_city": "Из какого города планируете вылет?",
            "date_from": "На какие даты планируете поездку?",
            "adults": "Сколько взрослых поедет?",
            "children": "Будут ли дети и какого возраста?",
            "budget_max": "Какой максимальный бюджет на поездку?",
        }
        return Analysis(**fields, missing_fields=[name for name, value in fields.items() if value is None],
                        questions=[question for name, question in prompts.items() if fields[name] is None])
