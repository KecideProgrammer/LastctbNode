# Poker API

Мультиплеерный Техасский холдем на **NestJS + Prisma + PostgreSQL + Socket.io + Docker**.
Только виртуальные фишки, без реальных денег.

## Быстрый старт

```bash
docker compose up --build
# Swagger: http://localhost:3000/docs
```

## Разработка

```bash
cp .env.example .env
npm install
docker compose up -d db
npx prisma migrate dev --name init   # создаёт prisma/migrations
npm run start:dev
npm test                             # тесты движка
```

## Архитектура

```
src/game/cards.ts          колода, надёжное перемешивание
src/game/evaluator.ts      лучшая комбинация из 7 карт
src/game/sidepots.ts       основной и побочные банки, выплаты
src/game/hand.ts           автомат одной раздачи (без I/O)
src/game/table-manager.ts  места, бай-ин, таймер хода, боты, история
src/game/game.gateway.ts   Socket.io: JWT, события, переподключение
```

**Ключевые решения**

- Сервер — единственный источник правды, клиенты отправляют только намерения.
- Закрытые карты видит только владелец, остальным приходит `null` до вскрытия.
- Баланс меняется только в транзакциях БД, каждое изменение пишется в журнал.
- Каждая раздача сохраняется вместе с журналом действий.

## REST

| Метод | Адрес | Описание |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | возвращает `accessToken` |
| GET | `/auth/me`, `/auth/leaderboard` | профиль, лучшие игроки |
| GET/POST | `/tables` | список / создание стола |
| GET | `/tables/history` | последние раздачи |

## Socket.io

Подключение:

```js
io(url, { auth: { token } })
```

Клиент → сервер (на каждое событие приходит ответ `{ ok, error? }`):

```
table:join {tableId, buyIn}
table:leave
table:addBot {tableId}
game:action {type: fold|check|call|raise|allin, amount?}
table:chat {text}
```

Для `raise` сумма означает «повысить до».

Сервер → клиент:

```
table:state, table:chat, table:left, auth:error
```
