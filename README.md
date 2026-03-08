# Notification Service

A Node.js notification service supporting instant notifications, scheduled notifications, real-time SSE updates, and Web Push — with Redis rate limiting and RabbitMQ async processing.

---

## Architecture
```
┌──────────────┐     POST /notifications     ┌─────────────────────┐
│   Client     │ ─────────────────────────► │    Express API      │
│              │                             │  (Rate Limit Check) │
│              │ ◄─── GET /notifications/    │                     │
│              │       stream (SSE)          └────────┬────────────┘
└──────────────┘                                      │
                                            Immediate │  Scheduled
                                                      ▼       ▼
                                          ┌──────────────┐  ┌──────────────┐
                                          │  RabbitMQ    │  │   MongoDB    │
                                          │  Queue       │  │  (stored)    │
                                          └──────┬───────┘  └──────┬───────┘
                                                 │                  │
                                                 │         ┌────────▼───────┐
                                                 │         │   Scheduler    │
                                                 │         │   Worker       │
                                                 │         │ (polls every   │
                                                 │         │   10 seconds)  │
                                                 │         └────────────────┘
                                                 ▼  (publishes when due)
                                          ┌──────────────┐
                                          │ Notification │
                                          │   Worker     │
                                          └──────┬───────┘
                                                 │
                                   ┌─────────────┼─────────────┐
                                   ▼             ▼             ▼
                              Web Push        MongoDB       SSE Event
                            (browser push) (update status) (real-time)
                                   │
                            (on failure x3)
                                   ▼
                          Dead-Letter Queue
```

## Components

| Component | Description |
|---|---|
| **Express API** | Accepts requests, enforces rate limiting, handles SSE |
| **Redis** | Sliding-window rate limiter (5 notifications/user/minute) |
| **RabbitMQ** | Async message queue (notification_queue + dead_letter_queue) |
| **MongoDB** | Persists all notifications and push subscriptions |
| **Notification Worker** | Consumes jobs, sends Web Push, retries on failure (x3) |
| **Scheduler Worker** | Polls MongoDB every 10s for due scheduled notifications |
| **SSE** | Real-time event streaming to connected clients |
| **Web Push** | Browser push notifications via VAPID |

---

## Project Structure
```
notification-service/
├── config/
│   ├── database.js         # MongoDB connection
│   ├── rabbitmq.js         # RabbitMQ connection + queue setup
│   └── redis.js            # Redis client
├── src/
│   ├── controllers/
│   │   └── notificationController.js
│   ├── middleware/
│   │   └── rateLimiter.js  # Redis rate limiting
│   ├── models/
│   │   ├── Notification.js
│   │   └── User.js
│   ├── routes/
│   │   └── index.js
│   ├── services/
│   │   ├── queueService.js
│   │   ├── sseService.js
│   │   └── webPushService.js
│   ├── workers/
│   │   ├── notificationWorker.js
│   │   └── schedulerWorker.js
│   └── index.js
├── .env.example
├── package.json
└── README.md
```

---

## Setup Instructions

### Prerequisites
- Node.js 18+
- MongoDB (local or Atlas)
- Redis (local or Redis Cloud)
- RabbitMQ (local or CloudAMQP)

### 1. Clone and Install
```bash
git clone <repo-url>
cd notification-service
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```

Fill in your `.env`:
```env
PORT=3000
MONGODB_URI=mongodb://localhost:27017/notification-service
REDIS_HOST=your-redis-host
REDIS_PORT=6379
REDIS_PASSWORD=your-redis-password
RABBITMQ_URL=amqp://your-cloudamqp-url
VAPID_PUBLIC_KEY=your-vapid-public-key
VAPID_PRIVATE_KEY=your-vapid-private-key
VAPID_EMAIL=mailto:admin@example.com
```

Generate VAPID keys:
```bash
npx web-push generate-vapid-keys
```

### 3. Run the Services

Open three terminals:
```bash
# Terminal 1 — API Server
npm start

# Terminal 2 — Notification Worker
npm run worker

# Terminal 3 — Scheduler Worker
npm run scheduler
```

---

## API Reference

### POST /api/notifications
Create an immediate or scheduled notification.

**Request:**
```json
{
  "userId": "user_001",
  "message": "Your order has shipped!",
  "title": "Order Update",
  "scheduleAt": "2026-12-25T10:00:00.000Z"
}
```
> `scheduleAt` is optional. Omit for immediate delivery.

**Response (201):**
```json
{
  "success": true,
  "notificationId": "65f3a...",
  "status": "queued",
  "message": "Notification queued for immediate delivery"
}
```

**Rate limit exceeded (429):**
```json
{
  "error": "Too Many Requests",
  "message": "Max 5 notifications per minute allowed.",
  "retryAfter": 42
}
```

---

### GET /api/notifications/stream?userId=\<id\>
Subscribe to real-time SSE events.
```bash
curl -N "http://localhost:3000/api/notifications/stream?userId=user_001"
```

**Events:**

| Event | When |
|---|---|
| `connected` | Client connects |
| `notification:queued` | Notification pushed to queue |
| `notification:sent` | Successfully delivered |
| `notification:failed` | Moved to dead-letter queue |

---

### GET /api/notifications/:id
Check notification status.

**Status values:** `pending` → `queued` → `processing` → `sent` / `failed` / `dead-lettered`

---

### POST /api/users/:userId/subscription
Save a Web Push subscription.
```json
{
  "subscription": {
    "endpoint": "https://fcm.googleapis.com/...",
    "keys": {
      "p256dh": "...",
      "auth": "..."
    }
  }
}
```

---

## Key Design Decisions

**Rate Limiting** — Redis `INCR` + `EXPIRE` per userId. Fails open if Redis is unavailable so users aren't blocked by infrastructure issues.

**Async Processing** — API immediately returns after queuing the job. Worker processes independently, decoupling request handling from delivery.

**Retry Logic** — On failure, worker requeues with exponential backoff (2s → 4s → 8s). After 3 failures, job moves to dead_letter_queue for manual inspection.

**Scheduled Notifications** — Stored in MongoDB with `status: pending`. Scheduler uses atomic `findOneAndUpdate` to claim jobs, preventing double-processing in multi-instance deployments.

**SSE** — In-memory Map tracks active connections per userId. Supports multiple tabs per user. Keep-alive pings every 30s prevent proxy timeouts.