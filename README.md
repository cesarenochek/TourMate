# TourMate

TourMate — рабочее пространство турагентства. Первый этап включает вход, роли менеджера и руководителя, семь разделов и демонстрационные записи.

## Запуск

Нужны Docker и Docker Compose. Выполните в корне проекта:

```bash
cp .env.example .env
docker compose up --build -d --wait
```

Откройте http://localhost:3000 и выберите «Войти как менеджер» или «Войти как руководитель». Для ручного входа используйте `manager@tourmate.test` или `admin@tourmate.test` с паролем `TourmateDemo!`. Эти учётные записи предназначены для демонстрации. Миграция и заполнение базы запускаются автоматически, данные PostgreSQL сохраняются в Docker-томе.

Чтобы остановить приложение, выполните `docker compose down`. Для запуска на другом порту измените `TOURMATE_PORT` в `.env`. Параметр `TOURMATE_COOKIE_SECURE=true` предназначен для HTTPS. `TOURMATE_DEMO_MODE=false` отключает демонстрационные учётные записи.

## Разработка без Docker

В первом терминале, с Python 3.12:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --port 8009 --reload
```

По умолчанию локальный API использует SQLite. Во втором терминале, с Node.js 22 или новее:

```bash
cd frontend
npm ci
npm run dev
```

Vite перенаправляет `/api` на локальный API. PostgreSQL можно подключить через `DATABASE_URL` в окружении backend.

## Проверки и структура

- В `backend` запустите `python -m pytest`. Тесты проверяют миграцию, вход, отзыв сессии, роли, изоляцию менеджеров и агентств, отключение деморежима.
- В `frontend` запустите `npm run build`. Команда проверяет TypeScript и собирает приложение.
- [PRD](PRD.md) описывает сценарий и тарифы, [архитектура](ARCHITECTURE.md) — устройство сервиса, [план](DEVELOPMENT_PLAN.md) — последовательность этапов, [AGENTS.md](AGENTS.md) — правила работы с репозиторием.

Демо позволяет просматривать диалоги, карточки заявок, туры, историю КП и персональные лимиты. Данные разделов вымышлены. Импорт, AI-анализ, редактирование заявок, подбор по параметрам клиента, генерация PDF и списание лимитов входят в следующие этапы.
