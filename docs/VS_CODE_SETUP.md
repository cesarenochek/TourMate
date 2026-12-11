# Быстрый запуск TourMate из VS Code на macOS

1. Установите [VS Code](https://code.visualstudio.com/download) и [Docker Desktop](https://www.docker.com/products/docker-desktop/). Запустите Docker Desktop. Откройте в VS Code **Терминал → Создать терминал**. Если `git --version` предлагает инструменты разработчика Apple, установите их через `xcode-select --install`.

2. Скачайте проект и создайте локальные настройки.

   ```bash
   git clone https://github.com/cesarenochek/TourMate.git
   cd TourMate
   cp -n .env.example .env
   docker compose version
   ```

3. В VS Code выберите **Файл → Открыть папку → TourMate**. Добавьте API-ключ в строку `OPENAI_API_KEY=` файла `.env`. Для анализа нужен ключ проекта с активным API-биллингом. Получить его можно в [настройках OpenAI API](https://platform.openai.com/api-keys).

4. Из папки `TourMate` запустите приложение.

   ```bash
   docker compose up --build -d --wait
   ```

   Откройте [http://localhost:3000](http://localhost:3000). Менеджер входит с `manager@hse.travel` и стартовым паролем `TourmateDemo!`. Compose сам запускает PostgreSQL, миграции Alembic и создание стартового аккаунта. Python и Node.js устанавливаются в контейнеры.

## Достаточно ли OpenAI API-ключа для демонстрации?

**Да, если** ключ действующий, проект OpenAI имеет оплату и доступ к модели, а контейнер может обращаться к `api.openai.com`. Подписка ChatGPT и биллинг OpenAI API оформляются отдельно. [Настройки API-биллинга](https://platform.openai.com/settings/organization/billing/overview)

В `.env` задаются `OPENAI_API_KEY` и `OPENAI_MODEL`. Модель по умолчанию — `gpt-4.1-mini` с поддержкой структурированных ответов. Compose передаёт переменные только сервису `backend`. Провайдер автоматически использует **OpenAI Responses API**, когда ключ задан. OpenAI извлекает параметры и вопросы из вручную импортированной переписки. Каталог туров и генерация PDF работают локально. Публичный домен и дополнительные ключи им не нужны.

Если приложение уже работает, после изменения `.env` пересоздайте контейнеры приложения. Образы пересобирать для изменения ключа не требуется.

```bash
docker compose up -d --force-recreate --wait backend frontend
```

В **Настройках → Анализ переписок** проверьте, что выбран OpenAI. Это подтверждает конфигурацию, а успешный анализ импортированного диалога подтверждает сам запрос. Для сетевого подтверждения посмотрите запросы в разделе Usage проекта OpenAI. Без ключа доступны импорт и просмотр. Анализ выдаёт инструкцию по настройке и сохраняет лимит.

## Проверка, логи и частые ошибки

```bash
curl -fsS http://localhost:3000/api/health
docker compose ps
docker compose logs --tail=80 backend frontend
```

Для проверки HTTPS из контейнера выполните запрос без ключа. Код 401 здесь означает, что сервер OpenAI доступен и запрос дошёл до проверки авторизации.

```bash
docker compose exec -T backend python -c 'import httpx; print(httpx.get("https://api.openai.com/v1/models", timeout=10).status_code)'
```

- Если терминал не видит `docker`, откройте Docker Desktop командой `open -a Docker`. Дождитесь запуска движка и повторите `docker --version` и `docker compose version`. Установите CLI-инструменты через настройки Docker Desktop, если их каталог отсутствует в `PATH`.
- Если порт занят, задайте `TOURMATE_PORT=3001` в `.env`, повторите запуск и откройте [http://localhost:3001](http://localhost:3001).
- При ошибке OpenAI 401 проверьте ключ. При 403 проверьте права ключа и модели. При 429 проверьте оплату, квоты и ограничения скорости проекта. При таймауте проверьте исходящий HTTPS из Docker и повторите анализ.
- Если контейнер PostgreSQL не запускается, начните с `docker compose logs db`. Учётные данные из `.env` должны соответствовать уже инициализированному тому.
- `docker compose down` остановит приложение с сохранением тома. Для запуска снова используйте `docker compose up -d --wait`.

## Обновление проекта из GitHub

Проверьте ветку `main` и сохраните незакоммиченные правки. Затем выполните команды в терминале VS Code.

```bash
git status --short --branch
git pull --ff-only origin main
docker compose up --build -d --wait
```

Если перед обновлением использовали **Stash**, верните правки через **Stash Pop**. При расхождении веток Git остановит обновление, чтобы вы могли сохранить локальные коммиты. Файл `.env` исключён из Git, а данные PostgreSQL остаются в томе. Для проверки всего маршрута откройте [план демонстрации](DEMO_GUIDE.md).
