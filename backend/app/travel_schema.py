from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_IMPORT_LENGTH = 60_000
ShortText = Annotated[str, Field(min_length=1, max_length=160)]
Age = Annotated[int, Field(ge=0, le=17)]
MissingField = Literal[
    "destination", "departure_city", "date_from", "date_to", "duration",
    "adults", "children", "budget_min", "budget_max", "currency", "meal_type",
    "hotel_preferences", "vacation_type", "additional_preferences", "hotel_category",
    "alternative_destinations", "required_features", "preferred_features", "restrictions",
    "duration_max", "period_note", "budget_note",
]


Feature = Literal["пляж рядом", "бассейн", "детский клуб", "детский бассейн", "пологий вход", "трансфер"]


class TripFields(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    destination: ShortText | None
    departure_city: ShortText | None
    date_from: date | None
    date_to: date | None
    duration: Annotated[int, Field(ge=1, le=365)] | None
    duration_max: Annotated[int, Field(ge=1, le=365)] | None = None
    period_note: ShortText | None = None
    adults: Annotated[int, Field(ge=1, le=99)] | None
    children: Annotated[list[Age | None], Field(max_length=30)] | None
    budget_min: Annotated[int, Field(ge=0, le=1_000_000_000)] | None
    budget_max: Annotated[int, Field(ge=0, le=1_000_000_000)] | None
    budget_note: ShortText | None = None
    currency: Literal["RUB", "USD", "EUR", "AED", "TRY", "THB", "CNY", "KZT", "GEL", "VND", "EGP"] | None
    meal_type: ShortText | None
    hotel_preferences: Annotated[str, Field(max_length=1000)] | None
    vacation_type: ShortText | None
    additional_preferences: Annotated[str, Field(max_length=1000)] | None

    alternative_destinations: Annotated[list[ShortText], Field(max_length=5)] | None = None
    hotel_category: Annotated[int, Field(ge=1, le=5)] | None = None
    required_features: Annotated[list[Feature], Field(max_length=6)] | None = None
    preferred_features: Annotated[list[Feature], Field(max_length=6)] | None = None
    restrictions: Annotated[list[ShortText], Field(max_length=12)] | None = None

    @model_validator(mode="after")
    def validate_ranges(self):
        if self.duration_max is not None and (self.duration is None or self.duration_max < self.duration):
            raise ValueError("Укажите диапазон ночей от меньшего числа к большему.")
        if self.date_from is not None and self.date_to is not None and self.date_from > self.date_to:
            raise ValueError("Дата окончания должна быть не раньше даты начала.")
        if self.budget_min is not None and self.budget_max is not None and self.budget_min > self.budget_max:
            raise ValueError("Максимальный бюджет должен быть не меньше минимального.")
        return self

    @property
    def duration_label(self) -> str | None:
        if self.duration is None:
            return None
        end = f"–{self.duration_max}" if self.duration_max and self.duration_max != self.duration else ""
        return f"{self.duration}{end} ноч."

    @property
    def route_label(self) -> str | None:
        return " или ".join(filter(None, [self.destination, *(self.alternative_destinations or [])])) or None


class Analysis(TripFields):
    changed_fields: Annotated[list[MissingField], Field(max_length=22)] = Field(default_factory=list)
    missing_fields: Annotated[list[MissingField], Field(max_length=22)]
    questions: Annotated[list[ShortText], Field(max_length=12)]


class ConversationImport(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    client: Annotated[str, Field(max_length=160)] = ""
    source: Literal["Текст", "TXT", "Telegram"]
    content: Annotated[str, Field(min_length=1, max_length=MAX_IMPORT_LENGTH)]
    channel: Literal["Telegram", "WhatsApp", "Почта", "Другое"] | None = None

    @model_validator(mode="after")
    def require_client(self):
        if self.source != "Telegram" and not self.client:
            raise ValueError("Введите имя клиента.")
        return self


class FollowUp(ConversationImport):
    revision: int = Field(ge=1)


class ConfirmRequest(BaseModel):
    fields: TripFields
    revision: int = Field(ge=1)


class ProposalCreate(BaseModel):
    tour_ids: list[int] = Field(min_length=1, max_length=6)
    checked_restrictions: list[ShortText] = Field(default_factory=list, max_length=12)
    comment: str = Field(default="", max_length=1600)
    revision: int = Field(ge=1)

    @model_validator(mode="after")
    def unique_tours(self):
        if len(set(self.tour_ids)) != len(self.tour_ids):
            raise ValueError("Не добавляйте один тур дважды.")
        return self
