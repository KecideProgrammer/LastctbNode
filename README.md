# Poker API

Multiplayer Texas Hold'em on **NestJS + Prisma + PostgreSQL + Socket.io + Docker**.
Virtual chips only, no real money.

## Quick start
```bash
docker compose up --build
# Swagger:  http://localhost:3000/docs
```

## Local development
```bash
cp .env.example .env
npm install
docker compose up -d db
npx prisma migrate dev --name init   # creates prisma/migrations (commit them)
npm run start:dev
npm test                             # engine unit + property tests
```

## Architecture
```
src/game/cards.ts       deck, crypto-secure shuffle
src/game/evaluator.ts   best-5-of-7 hand ranking (wheel, kickers)
src/game/sidepots.ts    main/side pots + payout with odd-chip rule
src/game/hand.ts        pure state machine of one hand (no I/O, fully testable)
src/game/table-manager.ts  runtime: seating, buy-in/cash-out (DB transactions),
                           turn timer, bots, hand history persistence
src/game/game.gateway.ts   Socket.io: JWT handshake, events, reconnect
```

Key decisions
- The server is the single source of truth; clients only send intents.
- Hole cards are sent per player (`publicView`); others see `null` until showdown.
- Balance changes happen only in DB transactions and every change is a ledger row.
- Every finished hand is stored with its action log (replay-ready).

## REST
| Method | Path | Description |
|---|---|---|
| POST | /auth/register, /auth/login | returns `accessToken` |
| GET | /auth/me, /auth/leaderboard | profile, top players |
| GET/POST | /tables | list / create a table |
| GET | /tables/history | last hands |

## Socket.io
Connect with `io(url, { auth: { token } })`.

Client -> server (all support an ack `{ ok, error? }`):
`table:join {tableId, buyIn}`, `table:leave`, `table:addBot {tableId}`,
`game:action {type: fold|check|call|raise|allin, amount?}` (raise amount = "raise to"), `table:chat {text}`

Server -> client: `table:state`, `table:chat`, `table:left`, `auth:error`
