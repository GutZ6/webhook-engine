# Reliable Webhook Delivery Platform

**Live Demo:** https://webhook-engine-murex.vercel.app

A database-backed webhook delivery system built with Next.js, TypeScript, PostgreSQL and Prisma.

The project explores reliable asynchronous delivery: persistent job queues, worker leases, retry scheduling, HMAC request signatures, idempotency and protection against server-side request forgery (SSRF).

## Features

### Queue and delivery
- Persistent webhook jobs stored in PostgreSQL.
- Separate API and worker processes.
- Atomic job claiming using PostgreSQL transactions and `FOR UPDATE SKIP LOCKED`.
- Lease tokens to prevent stale workers from completing jobs.
- Lease expiration and recovery of abandoned processing jobs.

### Reliability
- Exponential retry backoff with jitter.
- Configurable maximum delivery attempts.
- Per-delivery attempt history.
- Database-backed job status and retry scheduling.
- Idempotency keys included with outbound requests.

### Security
- HMAC-SHA256 request signatures.
- Timestamped signatures.
- HTTPS-only webhook destinations.
- URL validation and DNS resolution checks.
- Rejection of local, private and non-public IP destinations.
- DNS address pinning in the HTTP transport.
- TLS certificate verification.
- Bounded response-body size and request timeout.

### API
- Create and list webhook endpoints.
- Delete webhook endpoints.
- Dispatch events into the persistent queue.
- Endpoint secrets are not returned by the listing API.

## Technology Stack

- Next.js
- TypeScript
- Node.js
- PostgreSQL
- Prisma ORM
- React
- `ipaddr.js`

## Architecture

                 Application / Client
                         |
                         v
                  Next.js API
                         |
              +----------+----------+
              |                     |
              v                     v
        Endpoint API           Dispatch API
              |                     |
              v                     v
          PostgreSQL <-------- Webhook Jobs
                                   |
                                   v
                             Worker Process
                                   |
                         Claim job with lease
                                   |
                                   v
                           Secure HTTP client
                                   |
                         HTTPS + HMAC signature
                                   |
                                   v
                         Destination endpoint
                                   |
                                   v
                         DeliveryAttempt record

## Getting Started

### Requirements

- Node.js
- npm
- PostgreSQL database

### 1. Clone the repository

git clone https://github.com/GutZ6/webhook-engine.git

### 2. Install dependencies

npm install

### 3. Configure the database

Create a `.env` file in the project root:

DATABASE_URL="your-postgresql-connection-string"

Never commit `.env` or database credentials.

### 4. Generate Prisma Client and apply migrations

npx prisma generate
npx prisma migrate deploy

### 5. Start the development server

npm run dev

The application will be available at:

http://localhost:3000

### 6. Start the worker

In a separate terminal:

npm run worker

**Important:** Run the worker only after configuring and verifying your webhook destinations. The worker processes pending jobs from the database.

## API Overview

### Create an endpoint

`POST /api/endpoints`

Example request:

{
  "url": "https://your-public-https-endpoint.com/webhook",
  "description": "Order notifications"
}

The API generates an endpoint secret. Save it securely when returned.

### List endpoints

`GET /api/endpoints`

Endpoint listing omits endpoint secrets.

### Delete an endpoint

`DELETE /api/endpoints?id=YOUR_ENDPOINT_ID`

### Dispatch an event

`POST /api/dispatch`

Example request:

{
  "event": "user.created",
  "data": {
    "userId": "user-123"
  }
}

The API enqueues a job for each registered endpoint and returns HTTP `202` when queuing succeeds.

## Webhook Signing

Each delivery request includes the following headers:
- `x-signature`: `sha256=<hmac-sha256-hex>` (computed over `${timestamp}.${payload}` using the endpoint secret)
- `x-timestamp`: Unix timestamp in seconds
- `x-idempotency-key`: Unique delivery job ID (`job.id`)

## Wire Examples

### 1. Dispatch an event (`POST /api/dispatch`)

curl -X POST http://localhost:3000/api/dispatch \
  -H "Content-Type: application/json" \
  -d '{
    "event": "order.paid",
    "data": {
      "orderId": "ord_9f2a1c",
      "amount": 49900,
      "currency": "INR"
    }
  }'

Sample response:

{
  "queued": 12,
  "results": [
    {
      "endpointId": "f4ef6a05-4012-48dd-a726-f111f5d51de9",
      "jobId": "2278d5ca-5e14-4187-819d-28078616c26a",
      "status": "PENDING"
    }
  ]
}

### 2. Sample outbound HTTP delivery request

POST /webhook HTTP/1.1
Host: your-public-https-endpoint.com
Content-Type: application/json
x-timestamp: 1766763000
x-signature: sha256=8f9c2d4a6e1b0a3c5d7e9f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c
x-idempotency-key: 2278d5ca-5e14-4187-819d-28078616c26a

{"event":"order.paid","data":{"orderId":"ord_9f2a1c","amount":49900,"currency":"INR"}}

## Key Design Decisions

- **PostgreSQL `FOR UPDATE SKIP LOCKED` + lease tokens (no Redis):** Keeps job state and application data in a single transactional store, avoiding dual-write drift between a database and an external broker. `SKIP LOCKED` prevents concurrent workers from claiming the same row, while per-claim lease tokens reject stale completions if a job is reclaimed after lease expiration.
- **Pinned-IP SSRF protection:** Target URLs are validated for HTTPS, resolved via DNS, and checked against private/reserved IP ranges via `ipaddr.js`. Pinning the resolved IP at the HTTP transport layer prevents DNS rebinding attacks between validation and connection time.
- **Timestamped HMAC-SHA256 signing + idempotency key:** Signing `${timestamp}.${payload}` allows receivers to verify payload integrity and freshness, while passing `job.id` as `x-idempotency-key` enables safe receiver-side deduplication under at-least-once delivery.
- **Exponential backoff with jitter:** Failed deliveries retry with exponential backoff and random jitter up to the configured attempt cap to avoid thundering-herd retry spikes, with every attempt recorded in `DeliveryAttempt`.

## Testing

The repository contains focused scripts for testing:

- URL safety validation.
- HTTPS delivery and HMAC verification.
- Duplicate delivery recognition at the local test receiver.
- Database-backed job claiming and completion.
- Delivery-attempt persistence.
- Stale lease rejection.
- Concurrent job claiming and distinct lease-token assignment (`FOR UPDATE SKIP LOCKED`).

Run individual scripts with:

npx tsx scripts/test-url-safety.ts
npx tsx scripts/test-delivery.ts
npx tsx scripts/test-worker-lifecycle.ts
npx tsx scripts/test-stale-lease.ts
npx tsx scripts/test-concurrency.ts

Local HTTPS integration tests use test certificates under `scripts/certs/`. These certificates and their private keys must never be committed.

## Current Development Status

The following have been exercised successfully:

- Database migrations and Prisma validation.
- TypeScript compilation.
- Endpoint validation and secret-safe endpoint listing.
- Dispatch API and persistent queue insertion.
- HTTPS delivery and HMAC verification.
- Duplicate-delivery recognition in the local test receiver.
- Database-backed job completion and attempt persistence.
- Stale lease rejection.
- Concurrent worker job claiming and distinct lease-token assignment.
- Dependency audit with zero reported vulnerabilities.

Further work includes broader retry and crash-recovery testing, graceful shutdown, expanded SSRF edge cases and production-readiness hardening.

This is an actively developed engineering project, not a claim of exactly-once delivery. Webhook delivery systems generally need at-least-once semantics and receiver-side durable idempotency.

## Security Notes

- Never commit `.env`, `.env.local`, private keys, certificates or production secrets.
- Use HTTPS destinations.
- Review endpoint destinations before starting the worker.
- Treat delivery as at-least-once: receivers should deduplicate requests.
- Do not expose test-only transport code as a public security bypass.

## License

MIT