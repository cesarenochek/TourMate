import hashlib
import mimetypes
import secrets
import time
from collections.abc import Iterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pwdlib import PasswordHash
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .ai import AIProvider, OpenAIProvider, UnconfiguredAI
from .config import Settings
from .db import make_engine
from .catalog import TOURS
from .seed import LEGACY_DEMO_IDS
from .models import UsagePeriod
from .usage import PLANS, current_month, quota_for
from .models import Agency, LoginSession, User
from .workflow import create_workflow_router, list_records

COOKIE = "tourmate_session"
PREVIEW_HEADER = "X-TourMate-Session"
SESSION_SECONDS = 12 * 60 * 60
password_hash = PasswordHash.recommended()
dummy_hash = password_hash.hash(secrets.token_urlsafe(32))


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def public_profile(user: User, agency: Agency) -> dict:
    return {
        "id": user.id, "name": user.name, "email": user.email, "role": user.role, "is_demo": user.is_demo,
        "agency": {"name": agency.name, "email": agency.email, "phone": agency.phone},
    }


def create_app(settings: Settings | None = None, provider: AIProvider | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    engine = make_engine(settings.database_url)
    ai = provider or (OpenAIProvider(settings.openai_api_key, settings.openai_model)
                      if settings.openai_api_key else UnconfiguredAI())
    preview = settings.preview_session and settings.demo_mode

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        engine.dispose()

    api = FastAPI(title="TourMate API", version="0.1.0", lifespan=lifespan)

    def db() -> Iterator[Session]:
        with Session(engine) as session:
            yield session

    def session_token(request: Request) -> str:
        if preview and request.headers.get(PREVIEW_HEADER):
            return request.headers[PREVIEW_HEADER]
        return request.cookies.get(COOKIE, "")

    def can_login(user: User | None) -> bool:
        return bool(user and user.role == "manager"
                    and (not user.is_demo or (settings.demo_mode and user.id not in LEGACY_DEMO_IDS)))

    def current_user(request: Request, session: Session = Depends(db)) -> User:
        token = session_token(request)
        if len(token) != 43:
            raise HTTPException(401, "Войдите в TourMate.")
        login = session.get(LoginSession, digest(token))
        user = session.get(User, login.user_id) if login and login.expires_at > time.time() else None
        if (not can_login(user)
                or (preview and request.headers.get(PREVIEW_HEADER) and not user.is_demo)):
            raise HTTPException(401, "Войдите в TourMate.")
        return user

    api.include_router(create_workflow_router(db, current_user, ai))
    mimetypes.add_type("image/webp", ".webp")
    api.mount("/api/tour-photos", StaticFiles(directory=Path(__file__).with_name("tour_photos")), name="tour-photos")

    @api.middleware("http")
    async def cache_control(request: Request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/api/tour-photos/") and response.status_code in {200, 304}:
            response.headers["Cache-Control"] = "public, max-age=3600"
        elif path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @api.get("/api/health")
    def health():
        return {"status": "ok"}

    @api.get("/api/config")
    def config():
        return {"ai_configured": ai.name == "openai"}

    @api.post("/api/login")
    def login(payload: Credentials, request: Request, response: Response, session: Session = Depends(db)):
        user = session.scalar(select(User).where(User.email == payload.email.strip().lower()))
        if not can_login(user):
            user = None
        valid, replacement = password_hash.verify_and_update(payload.password, user.password_hash if user else dummy_hash)
        if not valid or user is None:
            raise HTTPException(401, "Проверьте почту и пароль.")
        if replacement is not None:
            user.password_hash = replacement
        now = int(time.time())
        session.execute(delete(LoginSession).where(LoginSession.expires_at <= now))
        previous_token = session_token(request)
        if len(previous_token) == 43:
            session.execute(delete(LoginSession).where(LoginSession.token_hash == digest(previous_token)))
        token = secrets.token_urlsafe(32)
        session.add(LoginSession(token_hash=digest(token), user_id=user.id, expires_at=now + SESSION_SECONDS))
        profile = public_profile(user, session.get(Agency, user.agency_id))
        session.commit()
        response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, httponly=True,
                            secure=settings.cookie_secure, samesite="strict", path="/api")
        if preview and user.is_demo:
            profile["preview_token"] = token
        return profile

    @api.post("/api/logout", status_code=204)
    def logout(request: Request, session: Session = Depends(db)):
        token = session_token(request)
        if len(token) == 43:
            session.execute(delete(LoginSession).where(LoginSession.token_hash == digest(token)))
            session.commit()
        response = Response(status_code=204)
        response.delete_cookie(COOKIE, path="/api", secure=settings.cookie_secure,
                               httponly=True, samesite="strict")
        return response

    @api.get("/api/me")
    def me(user: User = Depends(current_user), session: Session = Depends(db)):
        return public_profile(user, session.get(Agency, user.agency_id))

    @api.get("/api/workspace")
    def get_workspace(user: User = Depends(current_user), session: Session = Depends(db)):
        conversations, requests, proposals = list_records(session, user)
        period = session.get(UsagePeriod, (user.id, current_month()))
        return {"conversations": conversations, "requests": requests, "proposals": proposals,
                "quota": quota_for(user, period), "plans": PLANS,
                "tours": list(TOURS) if user.plan != "Basic" else [], "ai_provider": ai.name}


    return api


app = create_app()
