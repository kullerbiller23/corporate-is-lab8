# Corporate IS — Lab 8

Лабораторная работа №8: **Фронтенд на React + TypeScript — контракт API из OpenAPI, каталог на TanStack Query и React Router**.

Интернет-магазин на Django: каталог и поиск PostgreSQL, корзина, заказы с промокодами и письмами, личный кабинет, панель менеджера, REST API с JWT, production-подобный стенд. В лабораторной №8 добавлен SPA-фронтенд: OpenAPI-схема и генерация TypeScript-типов, каталог с фильтрами в адресе, карточка товара и отзывы, TanStack Query, React Router 8 в режиме данных, Vitest + MSW, подсказка при опечатке, хлебные крошки и общий debounce текстовых фильтров.

## Стек

- Python 3.13 в контейнере (`python:3.13-slim`), Python 3.15.2 на хосте для IDE/pre-commit
- Django 6.1.4, Django REST Framework 3.18.3
- `djangorestframework-simplejwt==5.5.1`, `django-filter==26.2`, `django-environ==0.14.0`, `psycopg2-binary==2.9.13`, `Pillow==13.0.0`
- `gunicorn==26.2.0`, `nginx:1.29-alpine` (production-стенд)
- PostgreSQL 16 (`pg_trgm`), Docker Compose, Mailpit (`axllent/mailpit`)
- `django-debug-toolbar` 9.0.0 (dev), `ruff==0.17.1`, `pre-commit==4.7.0`, `coverage==7.16.2`
- `drf-spectacular==0.30.0`, генератор типов `openapi-typescript@7.13.0` (через npx)
- Фронтенд: React 19.3.1, TypeScript 7.0.2, Vite 8.4.4, TanStack Query 5.108.9, React Router 8.5.5, `openapi-fetch` 0.17.0; Vitest 5.1.2, Testing Library 16.3.3, MSW 3.0.12, `oxlint` 1.97.0; в Docker — `node:24-slim`

## Что реализовано

### Корзина (`cart`)

- `Cart` — одна корзина на пользователя, у гостя в сессии хранится только `cart_id`; `CartItem` с уникальностью «корзина + товар» и количеством ≥ 1.
- `cart/services.py`: `get_cart()`, `set_quantity()` (ограничивает количество остатком товара), `add_to_cart()`, `merge_carts()` в транзакции.
- Сигнал `user_logged_in` сливает гостевую корзину с пользовательской (суммирует количества с учётом остатков), гостевая корзина удаляется.
- `cart/context_processors.py` добавляет `cart_count` в шапку; у анонима без корзины нет лишнего SQL-запроса, тест лабы №5 на 4 запроса каталога проходит.
- Только POST-операции: `POST /cart/add/<product_id>/`, `POST /cart/update/<product_id>/`; количество 0 удаляет позицию. Шаблон `cart_detail.html`, кнопка «В корзину» на карточке товара.
- Admin корзин с inline `CartItem` и autocomplete товара.

### Заказы (`orders`)

- `PromoCode`: код приводится к верхнему регистру, срок действия, лимит `max_uses`, счётчик `used_count`; `is_valid_now()`.
- `Order`: покупатель, статус (`new → confirmed → shipped → delivered`, отмена из `new`/`confirmed`), доставка (`pickup`/`courier`), суммы `subtotal`, `discount`, `delivery_cost`, `total`, `CheckConstraint courier_order_has_address`.
- `OrderItem` хранит снимок `product_name` и `price` (старые заказы не зависят от изменения цены товара), `OrderStatusLog` — история смены статусов.
- `orders/services.py`: `place_order()` — `@transaction.atomic`, `select_for_update()` товаров в порядке `pk` (защита от гонок и deadlock), проверка активности/остатка, промокод с блокировкой строки, расчёт скидки и доставки (курьер 500 ₽, бесплатно от 5000 ₽ после скидки), списание остатков через `F()`, `used_count + 1`, история, очистка корзины, письмо через `transaction.on_commit`.
- Проверка «курьер ⇒ адрес» есть в трёх местах: `CheckoutForm.clean` (ошибка поля формы), `place_order` (источник истины для всех входов, включая API) и `CheckConstraint` в БД (последний рубеж).
- `change_status()` — переходы только по таблице `Order.TRANSITIONS`, читает строку под `select_for_update`; при отмене возвращает остатки; `cancel_by_customer` перечитывает заблокированную строку, проверяет владельца и статус (нельзя отменить уже подтверждённый заказ по устаревшему объекту).
- Письма `orders/notifications.py` рендерят текстовые шаблоны и отправляют после COMMIT; ошибка SMTP (`OSError`) логируется через `logger.exception` и не отменяет заказ. Настройка Django 6.1 — `MAILERS` (SMTP); `EMAIL_HOST`/`EMAIL_PORT` в web переопределены на `mailpit:1025`, `DEFAULT_FROM_EMAIL` из env. Логгер `orders` настроен в `LOGGING`.
- Форма и страницы заказов: `CheckoutForm`, `CheckoutView`, `OrderListView`, `OrderDetailView`, POST `order_cancel`; шаблоны `checkout.html`, `order_list.html`, `order_detail.html`; ссылки «Корзина», «Мои заказы», «Панель менеджера» в шапке.
- Admin: `OrderAdmin` — позиции и история только для чтения, суммы/статус/покупатель только для чтения, удаление заказа запрещено; действия «Подтвердить», «Передать в доставку», «Отметить доставленными», «Отменить (вернуть товары на склад)» вызывают `change_status`. `PromoCodeAdmin` с поиском/фильтром.
- Команда `setup_groups` создаёт/обновляет группу «Менеджеры магазина» с 12 правами (просмотр/изменение заказов, промокодов, товаров, категорий, отзывов). В локальной БД `manager`: `is_staff=True`, `is_superuser=False`, состоит в этой группе и привязан к сотруднику.

### REST API и права

- JWT: `POST /api/auth/token/` (username/password → `access`, `refresh`), `POST /api/auth/token/refresh/`. В JWT: `user_id`, `token_type`, `exp`, `iat`; access живёт 15 минут, refresh — 7 дней (переменные `JWT_ACCESS_MINUTES`, `JWT_REFRESH_DAYS`).
- По умолчанию DRF: `JWTAuthentication` (первым), `SessionAuthentication`, `DEFAULT_PERMISSION_CLASSES = IsAuthenticated`, пагинация по 20. Каталог явно открыт: `permission_classes = [AllowAny]` у `CategoryViewSet` и `ProductViewSet`; действие отзывов использует `IsAuthenticatedOrReadOnly`.
- Корзина API (нужен access-токен): `GET /api/cart/`, `POST /api/cart/items/`, `PATCH|DELETE /api/cart/items/<product_id>/`. Создание корзины для гостя/сессии осталось для HTML, API требует аутентификацию.
- Заказы API: `GET /api/orders/` (свои для покупателя, все для менеджера), `POST /api/orders/` (оформление из корзины), `GET /api/orders/<id>/`, `POST /api/orders/<id>/cancel/`, `POST /api/orders/<id>/status/` (только `orders.change_order`). `OrderSerializer` только для чтения; `CheckoutSerializer` и `StatusChangeSerializer` — для записи.
- `orders/api.py`: `IsOrderManager` проверяет `orders.change_order`, покупатель получает 403 на смену статуса; чужой заказ в queryset покупателя отсутствует → 404. Менеджер видит все заказы.
- `/api/employees/` закрыт для покупателей: `StrictDjangoModelPermissions` требует `view_<model>` для GET/HEAD (обычный `DjangoModelPermissions` чтение не проверяет). Для покупателя — 403, анонимно — 401, суперпользователь — 200. Явная сортировка `order_by` убирает предупреждение пагинации о неупорядоченном списке.
- Изменение поведения: анонимный запрос больше не получает 403 там, где требуется вход — с JWT первым аутентификатором возвращается **401** (`WWW-Authenticate: Bearer`). Тест `test_review_via_api_requires_auth` обновлён с 403 на 401.

## Структура

```text
corporate-is-lab6/
├── cart/
│   ├── models.py, services.py, signals.py, apps.py, context_processors.py
│   ├── views.py, urls.py, admin.py, api.py
│   ├── templates/cart/cart_detail.html
│   ├── migrations/0001_initial.py
│   └── tests/{test_cart.py, test_api.py}
├── orders/
│   ├── models.py, services.py, notifications.py, forms.py, views.py, urls.py, admin.py
│   ├── serializers.py, api.py
│   ├── templates/orders/{checkout,order_list,order_detail}.html, orders/email/*.txt
│   ├── management/commands/setup_groups.py
│   ├── migrations/0001_initial.py
│   └── tests/{test_services.py, test_views.py, test_api.py}
├── catalog/, accounts/, employees/, config/, templates/
├── requirements/{base,dev}.txt, Dockerfile, docker-compose.yml, .env.example
└── README.md
```

## Запуск в Docker

```powershell
git clone https://github.com/kullerbiller23/corporate-is-lab6.git
cd corporate-is-lab6
Copy-Item .env.example .env
# заполнить SECRET_KEY и пароли; в Linux/macOS: cp .env.example .env
docker compose up -d --build
docker compose exec web python manage.py migrate
docker compose exec web python manage.py setup_groups
docker compose exec web python manage.py seed_catalog --images   # если каталог ещё пуст
docker compose exec web python manage.py createsuperuser
```

- Сайт: <http://localhost:8000/>
- Admin: <http://localhost:8000/admin/>
- Почтовый ящик Mailpit: <http://localhost:8025/>
- Swagger/OpenAPI не подключался; browsable API — на `/api/catalog/products/`, `/api/orders/` и других эндпоинтах.

Для уже существующего volume с БД lab5 данные сохранены: 13 сотрудников, 2 отдела, 10 категорий, 30 товаров, пользователи `admin`, `manager`, `buyer_lab5`. При переносе/запуске уже существующий volume может вызвать предупреждение Compose, что он создан не Compose — это не мешает работе.

### Почта

`MAILERS` в `config/settings/base.py` настроен на SMTP `EMAIL_HOST` (в web — `mailpit`) и `EMAIL_PORT` (1025). Сервис `mailpit` в `docker-compose.yml` публикует веб-интерфейс на 8025. В тестах используется тестовый e-mail backend Django; реальная отправка проверена через Mailpit. После проверки ручного сценария в Mailpit были видны письма «Заказ №… оформлен» и письма об изменении статуса.

## Основные команды

```powershell
docker compose ps
docker compose logs -f web
docker compose exec web python manage.py check
docker compose exec web python manage.py migrate
docker compose exec web python manage.py setup_groups
docker compose exec web python manage.py test --settings=config.settings.test
docker compose exec web coverage run manage.py test --settings=config.settings.test
docker compose exec web coverage report --fail-under=80
docker compose exec web coverage html     # htmlcov/index.html на хосте
```

`config/settings/test.py` использует `MD5PasswordHasher`, чтобы не тратить время на медленный хешер: 34 теста идут менее секунды. Запуск без `--settings=config.settings.test` тоже корректен. `coverage` настроен в `pyproject.toml`; `.coverage` и `htmlcov/` в `.gitignore`.

## Тесты и покрытие

- **34 теста, все OK**: 14 тестов каталога (12 из lab5 и 2 новых API-теста подсказок), 2 теста корзины, 7 тестов сервисов заказов, 3 теста HTML-представлений заказов, 5 API-тестов JWT/заказов/прав, 1 дополнительный тест и 2 теста hotfix-валидатора телефона.
- Дополнительный тест: `cart/tests/test_api.py::CartApiStockLimitTests::test_patch_quantity_more_than_stock_is_limited` — `PATCH /api/cart/items/<id>/` с количеством 999 для товара с остатком 3 возвращает `quantity=3`, `count=3`, `total=3000.00`.
- `coverage report` после добавления lab8: **TOTAL 1057 statements, 138 missed, 87%** (порог `--fail-under=80` пройден). Наименее покрыты `seed_catalog` (0%, демонстрационная команда), HTML-ветки корзины/заказов и admin-действия; критические сервисы заказов и API — 88–96%.
- Проверено, что 29 исходных тестов после включения JWT дают ожидаемое изменение: тест отзыва каталога с анонимным POST теперь ждёт 401 вместо 403.

## Ручные проверки

- Корзина: добавление, изменение количества (больше остатка → ограничение остатком), слияние гостевой корзины при входе; счётчик в шапке; 4 SQL-запроса страницы каталога сохранены.
- Сервис заказа до появления проверки в сервисе: курьер без адреса → `IntegrityError` `courier_order_has_address`, транзакция откатилась, заказ не создан, остаток и корзина целы; с адресом заказ №2 создан, остаток KT-001 40→38, письмо после COMMIT попало в Mailpit (всего 1 сообщение).
- После добавления проверки в сервис API-заказ курьером без адреса возвращает **400** «Для доставки курьером укажите адрес.», а не 500.
- Checkout через сайт: курьер без адреса → ошибка формы; с адресом и промокодом `student10` → subtotal 2990.00, discount 299.00, delivery 500.00, total 3191.00; остаток KT-001 38→37; письмо; отмена → статус `cancelled`, история `new → cancelled`, остаток 38, `used_count` не уменьшился; второй заказ с тем же промокодом → `used_count=2`, третий → ошибка промокода; после трёх попыток заказ не создан.
- `setup_groups`: «Менеджеры магазина» — 12 прав. `manager`: `is_staff=True`, `is_superuser=False`, в группе, привязан к Смирновой. В admin видна только разрешённая часть; у заказа нет редактируемого статуса и удаления (удаление → 403); действие «Отметить доставленными» для нового заказа даёт предупреждение и не меняет статус; у менеджера в шапке есть «Панель менеджера», у покупателя — нет.
- API-цепочка на реальном HTTP: JWT для buyer/manager/admin; без токена `/api/orders/` → 401; каталог без токена → 200; buyer JWT: `POST /api/cart/items/` → 200, `POST /api/orders/` без адреса → 400, с адресом → 201 (3080.00), отмена заказа → 200 (`new → cancelled`), второй заказ → 201 (1790.00); buyer POST статуса → 403; buyer `GET /api/employees/` → 403; аноним `GET /api/employees/` → 401; superuser → 200 (13); manager видит все заказы, подтверждает второй заказ → 200 (`new → confirmed`), недопустимый переход `confirmed → new` → 400; refresh-токен выдаёт новый access-токен. В JWT: `user_id`, `token_type=access`, срок access 15 минут.
- Письма после ручных/API-проверок видны в Mailpit (SMTP `mailpit:1025`), `MAILERS` использует SMTP-бэкенд, `DEFAULT_FROM_EMAIL = Магазин <shop@example.com>`.

## Счётчик промокода при отмене заказа

`used_count` намеренно **не уменьшается** при отмене: лимит считает факты оформления заказов с промокодом, а не только успешно завершённые покупки. Иначе покупатель мог бы обходить `max_uses`, оформляя и отменяя заказы, а также появилась бы гонка/необходимость сложного пересчёта. Это осознанный консервативный выбор для учебной версии. С точки зрения бизнеса он не всегда справедлив: если заказ отменён по вине магазина (нет товара, ошибка) или покупатель отменил его до подтверждения, клиент может ожидать возврата использования. Для реального сервиса нужно явно описать политику (например, возвращать использование только при отмене менеджером/по вине магазина или при отмене до подтверждения) и реализовать её отдельной операцией с аудитом, а не автоматическим уменьшением счётчика.

## Git-flow

- `main` не изменялся; `develop` — ветка по умолчанию и защищена (PR, approvals=0, запрет force push, только merge commits).
- `feature/cart-orders` → [PR №1](https://github.com/kullerbiller23/corporate-is-lab6/pull/1) → `develop` merge-коммитом; ветка удалена.
- `feature/orders-api` → [PR №2](https://github.com/kullerbiller23/corporate-is-lab6/pull/2) → `develop` merge-коммитом; ветка удалена. В описании PR №2 явно указано изменение поведения API: анонимам теперь 401 вместо 403, `/api/employees/` требует право `view_employee` (закрыт для покупателей `StrictDjangoModelPermissions`).
- Работа по-прежнему идёт через `ruff`/`pre-commit`; форматирование и миграции следуют правилам лабораторной №4.

## Production-подобный стенд (лабораторная №7)

### Образ и сервисы

- `Dockerfile` содержит stages `base`, `dev`, `builder`, `prod`:
  - `dev` — `requirements/dev.txt`, runserver, bind mount, как в lab4–6;
  - `builder` — создаёт `/opt/venv` и ставит только `requirements/base.txt`;
  - `prod` — копирует venv из builder, код от `app:app`, `DJANGO_SETTINGS_MODULE=config.settings.prod`, `ENTRYPOINT /app/docker/entrypoint.sh`, `CMD gunicorn config.wsgi:application -c docker/gunicorn.conf.py`. В образе нет `debug_toolbar`.
- `docker/gunicorn.conf.py`: bind `0.0.0.0:8000`, 3 воркера (`GUNICORN_WORKERS`), timeout 30, access/error log в stdout/stderr.
- `docker/entrypoint.sh` (LF, исполняемый): `collectstatic --noinput`, затем `exec "$@"`.
- `docker-compose.prod.yml` (`name: shop-prod`) — сеть сервисов:
  - `db` — PostgreSQL 16, healthcheck `pg_isready`, volumes `pgdata`, БЕЗ портов на хосте;
  - `migrate` — тот же prod-образ, `entrypoint: []`, `python manage.py migrate --noinput`, `restart: "no"`, ждёт `db: service_healthy`;
  - `web` — gunicorn, ждёт `migrate: service_completed_successfully`, healthcheck через `http://localhost:8000/healthz/`, volumes `static_data` и `media_data`;
  - `nginx` — `nginx:1.29-alpine`, порты 80/443, ждёт `web: service_healthy`, отдаёт `/static/` и `/media/` из volumes, проксирует остальное на `web:8000`;
  - `mailpit` — интерфейс на `127.0.0.1:8026`.
- Nginx: HTTP 301 → HTTPS, TLS с самоподписанным сертификатом, HTTP/2, gzip, `client_max_body_size 10m`, `X-Forwarded-Proto https`.
- `config/health.py`: `/healthz/` выполняет `SELECT 1` и возвращает JSON `{"status": "ok", "version": __version__}`; `SECURE_REDIRECT_EXEMPT = [r"^healthz/$"]` пропускает healthcheck без HTTPS-редиректа.
- `config/__init__.py` хранит `__version__`: до релиза 0.9.0, в релизе 1.0.0, после hotfix — 1.0.1.

### `.env.prod` (не коммитится)

Создать `.env.prod` из `.env.prod.example`, заменить `change-me`, сгенерировать отдельные секреты:

```powershell
Copy-Item .env.prod.example .env.prod
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

| Переменная | Назначение |
|---|---|
| `APP_VERSION` | тег образа `shop-web:<APP_VERSION>`; им управляется версия стенда |
| `SECRET_KEY` | ключ Django для стенда (не равен ключу dev) |
| `ALLOWED_HOSTS` | `localhost` |
| `CSRF_TRUSTED_ORIGINS` | `https://localhost` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | база `shop` и пароль стенда |
| `GUNICORN_WORKERS` | число рабочих процессов gunicorn |
| `LOG_LEVEL` | уровень логов приложений |

`.env.prod`, `nginx/certs/` и `backups/` — в `.gitignore` и `.dockerignore`. `.env.prod.example` (без секретов) — в репозитории.

### Сертификат и запуск

Сертификат для `localhost` (Git Bash):

```bash
mkdir -p nginx/certs
openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
  -keyout nginx/certs/localhost.key -out nginx/certs/localhost.crt \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
```

На Windows путь `/CN=localhost` может преобразоваться MSYS; тогда используйте `MSYS_NO_PATHCONV=1` или `-subj "//CN=localhost"`.

Поднять стенд одной командой (нужны свободные порты 80 и 443):

```powershell
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod ps -a
```

Порядок запуска: `db` (healthy) → `migrate` (Exited 0) → `web` (healthy) → `nginx`; отдельно `mailpit`. После первого запуска наполнить отдельную базу стенда:

```powershell
docker compose -f docker-compose.prod.yml --env-file .env.prod exec web python manage.py seed_catalog --images
docker compose -f docker-compose.prod.yml --env-file .env.prod exec web python manage.py setup_groups
docker compose -f docker-compose.prod.yml --env-file .env.prod exec web python manage.py createsuperuser
```

Адреса:

- <https://localhost/> — магазин по HTTPS (самоподписанный сертификат: в браузере принять риск);
- <https://localhost/admin/> — admin;
- <https://localhost/healthz/> — статус и версия;
- <http://localhost:8026/> — Mailpit стенда;
- <http://localhost/> — 301 на HTTPS.

Браузер может помнить HSTS для localhost из-за `Strict-Transport-Security: max-age=60` и минуту открывать dev `http://localhost:8000` по HTTPS; для разработки используйте `http://127.0.0.1:8000`.

### Повседневные команды управления стендом

```powershell
# пересобрать/поднять выбранную версию
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
# переключить версию без сборки (образ уже есть)
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --no-build
# остановить, сохранив данные
docker compose -f docker-compose.prod.yml --env-file .env.prod down
# ЛОГИ
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f web
# проверка
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T web python manage.py check --deploy
# тесты
docker compose exec web python manage.py test --settings=config.settings.test
```

### Проверка стенда (выполнено)

- `curl.exe -I http://localhost/` → `HTTP 301`, `Location: https://localhost/`, сервер `nginx/1.29.8`.
- `curl.exe -sk https://localhost/healthz/` → `{"status": "ok", "version": "0.9.0"}` (до релиза); HTTPS-ответ главной содержит `Strict-Transport-Security: max-age=60; includeSubDomains; preload`, `X-Frame-Options: DENY`.
- `https://localhost/static/admin/css/base.css` → 200 `text/css`, `Expires`/`Cache-Control` от nginx; картинка `/media/products/2026/12/kt-001.png` → 200 `image/png` (nginx).
- `manage.py check --deploy` в prod-контейнере → `System check identified no issues (0 silenced).`
- `docker compose ... exec web python -c "import debug_toolbar"` → `ModuleNotFoundError` (dev-зависимостей нет), `id` → `uid=1000(app)`.
- `docker images shop-web` → `shop-web:0.9.0` (315 MB).
- Реальная HTTPS-покупка через nginx с включённым CSRF: регистрация `buyer_prod`, добавление KT-001, checkout курьером с адресом → создан заказ №1; письмо появилось в Mailpit стенда (0→1); поддельный `Origin: https://evil.example` → 403.

### Резервное копирование и восстановление

```powershell
mkdir backups
docker compose -f docker-compose.prod.yml --env-file .env.prod exec db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/shop.dump'
docker compose -f docker-compose.prod.yml --env-file .env.prod cp db:/tmp/shop.dump backups/shop-1.0.1.dump
```

Проверка восстановления (на копии стенда):

```powershell
# имитация аварии: удалить заказы
docker compose -f docker-compose.prod.yml --env-file .env.prod exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM orders_orderstatuslog; DELETE FROM orders_orderitem; DELETE FROM orders_order;"'
# восстановление
docker compose -f docker-compose.prod.yml --env-file .env.prod cp backups/shop-1.0.1.dump db:/tmp/restore.dump
docker compose -f docker-compose.prod.yml --env-file .env.prod exec db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists /tmp/restore.dump'
```

`backups/` не коммитится и не попадает в образ. Копию проверяли полным циклом: удалили заказы → `pg_restore` → заказы и история вернулись.

### Релиз 1.0.0

- `release/1.0.0` создана от `develop`; в ней `__version__ = "1.0.0"` и `CHANGELOG.md` (раздел `1.0.0` — 2026-12-19).
- PR `release/1.0.0 → main` влит merge-коммитом; на коммит слияния в `main` поставлен аннотированный тег `v1.0.0`; ветка релиза влита обратно в `develop` PR merge-коммитом и удалена.
- Стенд разворачивался из проверенного тега `v1.0.0`: `git checkout v1.0.0`, `APP_VERSION=1.0.0` в `.env.prod`, `docker compose ... up -d --build`; `/healthz/` → `{"status": "ok", "version": "1.0.0"}`. Данные стенда сохранились.

### Hotfix 1.0.1

- Ветка `hotfix/1.0.1` создана от `main` (не от `develop`), чтобы исправление попало в работающую версию без незавершённых изменений.
- `orders/validators.py::normalize_phone()` приводит российские номера к `+7XXXXXXXXXX`: `+7 913 123-45-67`, `8 (913) 123-45-67`, `89131234567`, `9131234567` → `+79131234567`; короткие/иностранные/нечисловые значения → `ValidationError`.
- `CheckoutForm.clean_phone()` использует валидатор (ошибка под полем формы); `CheckoutSerializer.validate_phone()` переводит Django `ValidationError` в DRF `ValidationError` (ответ 400 с ошибкой у поля `phone`). Это единое правило для HTML-формы и API.
- `orders/tests/test_validators.py`: 2 теста (`SimpleTestCase`, `subTest`); API-тесты обновлены: телефон `8 (913) 000-00-00`, после заказа проверяется сохранённый `+79130000000`. Всего 34 теста, все OK.
- `config/__init__.py` → `__version__ = "1.0.1"`; в `CHANGELOG.md` сверху добавлен раздел `[1.0.1] — 2026-12-19` с описанием исправления.
- Коммиты: `fix(orders): normalize customer phone number` и `chore(release): 1.0.1`. PR `hotfix/1.0.1 → main` влит merge-коммитом, на коммит слияния поставлен аннотированный тег `v1.0.1`; затем hotfix влит в `develop` merge-коммитом (отдельный PR) и ветка удалена.
- Стенд обновлён тегом `v1.0.1` (`APP_VERSION=1.0.1`, `up -d --build`): `/healthz/` → 1.0.1; новый заказ через HTTPS с телефоном `8 (913) 555-12-34` сохранён как `+79135551234`, некорректный номер отклоняется.

### Откат и резервное копирование (проверено)

- Откат версии: в `.env.prod` выставить `APP_VERSION=1.0.0`, выполнить `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --no-build`; через несколько секунд `/healthz/` → `1.0.0`. Затем вернуть `APP_VERSION=1.0.1` и снова `up -d --no-build` → `1.0.1`. Образы `shop-web:1.0.0` и `shop-web:1.0.1` остаются локально, поэтому сборка не нужна. Откат кода без отката несовместимой схемы БД сломал бы приложение: миграции в hotfix не менялись, поэтому он безопасен.
- Резервная копия: `pg_dump -Fc` внутри контейнера `db`, копия через `docker compose cp` в `backups/shop-1.0.1.dump` (вне Git/образа). Проверка: удалили строки `orders_orderstatuslog`, `orders_orderitem`, `orders_order` → заказов 0 → `pg_restore --clean --if-exists` → заказы и история вернулись. Файлы `backups/` и `nginx/certs/` игнорируются Git и Docker.

### Git-flow лабораторной №7

- `feature/prod-stack` → PR №1 в `develop` (merge commit `3c0d9cf`) → ветка удалена.
- `release/1.0.0` → PR №2 в `main` (merge commit `3e191da`), аннотированный тег `v1.0.0`; обратный PR №3 `release/1.0.0 → develop` (merge commit `360f1c2`), ветка удалена.
- `hotfix/1.0.1` → PR в `main` (merge commit), тег `v1.0.1`; PR обратно в `develop` (merge commit), ветка удалена.
- В `git log --oneline --graph --all` видны слияния feature-, release- и hotfix-веток; `main` содержит релизы 1.0.0 и 1.0.1, `develop` — их обратные слияния.

## Лабораторная №8 — React + TypeScript витрина

База: `develop` лабораторной №7 (v1.0.1, hotfix телефона). Контрольная точка №1 из части 8 lab7 (релиз 1.1.0) не выполнялась.

### OpenAPI и схема

- В `requirements/base.txt` добавлен `drf-spectacular==0.30.0`; в `INSTALLED_APPS` — `drf_spectacular`, в `REST_FRAMEWORK` — `DEFAULT_SCHEMA_CLASS: drf_spectacular.openapi.AutoSchema`.
- `SPECTACULAR_SETTINGS`: `TITLE: "Магазин: REST API"`, `VERSION: "1.2.0"`, `SERVE_INCLUDE_SCHEMA: False`, `COMPONENT_SPLIT_REQUEST: True` (отдельные `Product` и `ProductRequest`).
- `config/urls.py`: `/api/schema/` (YAML) и `/api/docs/` (Swagger UI); проверено: оба адреса отвечают 200, Swagger показывает параметры `ProductFilter`.
- Исправлены неточности схемы:
  1. `Product.in_stock -> bool`, `Product.discount_percent -> int`, `ProductSerializer.get_rating(...) -> float | None` — вместо строк;
  2. `CategorySerializer.parent = SlugRelatedField(..., allow_null=True)` — корневая категория действительно `parent: null`;
  3. `@extend_schema` на `ProductViewSet.reviews`: GET `responses=ReviewSerializer(many=True)`, POST `request=ReviewSerializer, responses={201: ReviewSerializer}`, `@action(..., pagination_class=None)` — массив отзывов, не товар и не пагинированный объект.
- `python manage.py spectacular --validate --file /tmp/schema.yml`: предупреждений/ошибок по **catalog** нет. Оставшиеся 5 warnings и 15 errors относятся к `cart`/`orders` и запланированы к исправлению в lab9 (по методичке).
- **Самостоятельное задание 1 (подсказка при опечатке):** `GET /api/catalog/suggest/?q=…` — `SuggestAPIView`, `SuggestionSerializer` с `suggestion: string | null`, `slug: string | null`. Использует `Product.objects.active().similar_to(q).first()`, описан в OpenAPI и типах. На dev: `q=канбон` → `{"suggestion":"Книга «Канбан»","slug":"bk-007"}`. Добавлены 2 Django API-теста (нашлась подсказка / null без совпадений), всего backend-тестов 34.
- После изменения схемы `npm run api:types` заново сгенерировал `frontend/src/api/schema.d.ts` (≈1300 строк); файл коммитится.

### Фронтенд

- `frontend/` создан `create-vite` с шаблоном `react-ts`; удалены демо-файлы. Node 24 LTS в Docker-образе `node:24-slim`; на хосте Node 26.14, npm 11.21 (совместим).
- В `docker-compose.yml` добавлен сервис `frontend` (перед `mailpit`): `node:24-slim`, `npm ci && npm run dev -- --host 0.0.0.0`, порт `${FRONTEND_HOST_PORT:-5173}:5173`, `VITE_PROXY_TARGET: http://web:8000`, volume `frontend_node_modules`; в `.env.example` — `FRONTEND_HOST_PORT=5173`, в `.dockerignore` — `frontend/`.
- `vite.config.ts`: прокси `/api` и `/media` на `process.env.VITE_PROXY_TARGET ?? http://127.0.0.1:8000` с `changeOrigin: false`; поэтому Django видит `Host: localhost:5173`. Проверено `curl http://localhost:5173/api/catalog/products/?page=1` → 20 results, `next` ведёт на `http://localhost:5173/...`.
- `package.json`: `dev`, `build`, `lint` (oxlint), `typecheck`, `test`, `test:watch`, `preview`, `api:types` (`npx --yes openapi-typescript@7.13.0 http://localhost:8000/api/schema/ -o src/api/schema.d.ts`). `openapi-typescript` не ставлю в dependencies: он требует TypeScript 5, а здесь 7.
- `src/api/client.ts` — `openapi-fetch` клиент с `baseUrl: window.location.origin`, динамическим `fetch`, `ApiError` и `toApiError`; экспорт типов `Category`, `Product`, `ProductPage`, `Review` из сгенерированной схемы.
- `src/api/queries.ts` — `categoriesQuery` (staleTime 10 минут), `productsQuery` (placeholderData `keepPreviousData`, `queryKey ['products','list',query]`), `productQuery`, `reviewsQuery`, `suggestionQuery`; все через `api.GET`, проверяют `error` и передают `signal`.
- `src/lib/catalogParams.ts` — валидирует `q`, `category`, `price_min`, `price_max`, `in_stock`, `on_sale`, `ordering` (белый список), `page` (целое >1); `src/lib/format.ts` — `Intl.NumberFormat`/RUB; `src/lib/categoryTree.ts` — плоский список с `parent` → дерево.
- `src/router.tsx` — `createBrowserRouter`: `RootLayout` с `ErrorBoundary: RouteError`, `HydrateFallback`, loader каталога/корня через `prefetchQuery` (`categoriesQuery`, `productsQuery`), loader товара через `ensureQueryData(productQuery(slug))`, `RouteError` (404 товара → «Не найдено»), `NotFoundPage` для `*`, вложенные маршруты. `main.tsx` — `QueryClientProvider` + `RouterProvider` + `ReactQueryDevtools`.
- Компоненты: `CategoryNav` (дерево категорий), `Filters` (управляет URL), `ProductCard` (наведение/фокус → `prefetchQuery(productQuery)`), `Pagination`, `ProductGridSkeleton`, `RootLayout`, `RouteError`, `NotFoundPage`, `ProductPage` (suspense, отзывы), `Reviews`, `Breadcrumbs`.
- Состояние в адресе: `/?category=books`, `?ordering=-price`; смена сортировки удаляет `page`. Запросы через прокси проверены: всего 30 товаров (20 на странице, `next` с localhost:5173), «Книги» — 8, поиск `q=канбан` — 1 товар, `ordering=-price` первым отдаёт MacBook Air (119990.00), `q=канбон` — 0 и suggestion.
- `npm run typecheck` / `npm run lint` / `npm run build` — без ошибок (Vite build: 171 modules, JS 366.56 kB / gzip 115.22 kB). `vitest` — **11 тестов, все OK**: 7 базовых (2 catalogParams, 1 categoryTree, 4 CatalogPage) + подсказка, debounce цены, хлебные крошки и ProductList.

### Самостоятельные задания (часть 10)

1. **Подсказка при опечатке** — API `/api/catalog/suggest/` + `suggestionQuery`; `CatalogPage` при `results.length === 0` и наличии `q` делает запрос и показывает ссылку «Возможно, вы искали: …». API-тесты и тест компонента с MSW добавлены.
2. **Хлебные крошки** — `src/components/Breadcrumbs.tsx`: из `categoriesQuery` (уже в кэше) строит цепочку `parent` до корня, показывает `Главная → …категории… → товар`; `ProductPage` заменил одиночную ссылку на категорию. Тест в `Breadcrumbs.test.tsx`.
3. **Общий debounce текстовых фильтров** — `Filters.tsx`: `values` для `q`, `price_min`, `price_max`, `scheduleUpdate` с единым таймером 300 мс для каждого поля и очисткой таймеров при unmount. Тест в `CatalogPage.test.tsx` (три `fireEvent.change` → нет запроса через 150 мс → ровно один запрос через суммарно 300+ мс, `price_min=1000` в URL).

### Ревью кода ассистента (часть 9)

- `frontend/CODE_REVIEW.md`: разбор **14 проблем** исходного компонента (react-router-dom, any, useEffect без кэша/отмены, абсолютный URL, незакодированная категория, нет проверки `response.ok`, пагинация `results`, пустые deps, гонка, строки вместо Decimal, `key={i}`, id вместо slug, `<li>` для итога и т.д.).
- Исправленный компонент — `frontend/src/components/ProductList.tsx` (**26 строк**): типизированный проп, `useQuery(productsQuery({ category }))`, состояния загрузки/ошибки/`refetch`, ссылки `/products/${product.slug}`, `key={product.id}`, `formatPrice`, сумма в целых копейках и вне списка. API отдаёт только страницу, поэтому подпись «Итого по странице»; бизнес-итог заказа считает сервер.
- `ProductList.test.tsx` с MSW проверяет категорию в запросе, отрисовку товаров, slug-ссылки и сумму 1290.00 + 1190.00 = 2480 ₽.

### Проверки

```powershell
docker compose exec web python manage.py test --settings=config.settings.test
docker compose exec web coverage run manage.py test --settings=config.settings.test
docker compose exec web coverage report --fail-under=80
docker compose exec web python manage.py spectacular --validate --file /tmp/schema.yml
docker compose exec web python manage.py makemigrations --check --dry-run
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
```

- Backend: **34 теста OK**, coverage **87%** (1057 statements, 138 missed); makemigrations — No changes detected; `manage.py check` — no issues.
- Frontend: **11 тестов OK**, typecheck/lint/build без ошибок.
- В `.pre-commit-config.yaml` добавлены локальные хуки `frontend-lint` (`npm --prefix frontend run lint`) и `frontend-typecheck` (`npm --prefix frontend run typecheck`); для тестов они не блокируют, но запускаются отдельно командой `npm test`.
- AGENTS.md в корне описывает стек и правила для ИИ-ассистентов; в `README` и `frontend/README.md` описаны запуск, API, тесты и самостоятельные задания.
