# Project 9 recap: where we are (written 2026-12-17)

Full step log with every mistake: `PLAN.md` → "Notes / lessons learned". This file is the short version.

## The problem this project solves
Until project 8, every problem was found by hand (`docker compose logs`, `ps`, `df -h`) after someone noticed the site was down.
Goal: the system tells US first.
- **Metrics** = numbers over time (requests/s, errors, CPU). Cheap. Good for dashboards and alerts.
- **Logs** = text events ("what exactly happened at 10:32").
- **Alerts** = someone gets a message when a number looks bad.

## What runs now (one `docker compose up -d`, `.env` has `COMPOSE_FILE=...:docker-compose.monitoring.yaml`)

```
        METRICS (pull)                                   LOGS (push)

api copies ──/metrics──┐                       every container's stdout
postgres ─► postgres-exporter :9187 ─┤                  │ (Docker socket)
host ─────► node-exporter :9100 ─────┤                  ▼
                                     ▼                alloy
                              prometheus :9090          │
                              (stores numbers)          ▼
                                     │                 loki
                                     │            (stores log lines)
                                     └──────► grafana ◄─┘
                                        127.0.0.1:3001 (only draws)
```

| Piece | What it does | Where |
|---|---|---|
| `/metrics` in the api | counts requests (`http_requests_total`) and their duration (histogram), labelled by route pattern + status | `api/src/metrics.ts`, `metrics.controller.ts` |
| request logger | one JSON line per request on stdout (level, method, path, status, ms) | `api/src/request-logger.ts` |
| Prometheus | every 15 s calls `/metrics` on each target and stores the numbers. UI only on `127.0.0.1:9090` | `prometheus/prometheus.yml` |
| postgres-exporter | logs into Postgres as read-only user `exporter`, turns its statistics into `/metrics` | compose file |
| node-exporter | the host's CPU, RAM, disk as `/metrics` (host `/` mounted read-only) | compose file |
| Grafana | dashboard "API overview": requests/s, errors %, p95 latency, CPU, memory, DB connections. Loaded from a file in git, survives a volume wipe | `grafana/dashboards/api-overview.json`, `grafana/provisioning/` |
| Loki | stores logs; indexes only the labels (`service`, `container`), not the text | compose file |
| Alloy | the agent: reads every container's stdout via the Docker socket, adds labels, pushes to Loki | `alloy/config.alloy` |

## Steps
| Step | What | State |
|---|---|---|
| 0 | Warm-up | ✔ |
| 1 | `/metrics` endpoint in the api | ✔ |
| 2 | Prometheus scrapes it | ✔ |
| 3 | Exporters: Postgres + host | ✔ |
| 4 | Grafana dashboard | ✔ |
| 5 | Logs with Loki + Alloy | ✔ |
| **6** | **Alert to Telegram (Alertmanager)** | **⏳ next** |
| 7 | Keep it private (nginx blocks `/api/metrics`, retention) + CI | |
| 8 | Break it | |
| 9 | Explain-it run | |
| 10 | Cleanup + cheat sheet | |

"Done when": dashboard ✔, logs in Grafana ✔, Telegram alert on api down ✗ (that is Step 6).

## Key ideas so far (the ones worth remembering)
- **Pull**: Prometheus calls the targets. A failed call is itself information → `up` = 0, without the dead app reporting anything.
- **Counters only go up** and live in the process's memory → 0 after a restart; `rate()` handles that and picks the time window later.
- **Every label combination is its own series.** `status="200"` and `status="304"` are separate lines → `sum()` to get one number.
- **An exporter sits in between**: Prometheus never talks to Postgres. Exporter down → target DOWN. Exporter up but Postgres refuses it → target UP, `pg_up` = 0.
- **p95, not average**: one slow request hides in the average.
- **Grafana stores nothing important**: metrics are in Prometheus, logs in Loki, the dashboard is a file in git.
- **Loki sees only stdout/stderr**. A log file inside the container is invisible.
- **Few labels in Loki** (`service`), never one per user id (100,000 streams).
- **Metrics and logs are two separate pipelines**; only Grafana reads both.
- `ports:` is only for reaching a container from the HOST; containers on the same network talk without it. A published port skips ufw → monitoring UIs on `127.0.0.1:` only.

## Next: Step 6 in short
Prometheus gets a **rule** (`up{job="api"} == 0` for 1 minute → alert "ApiDown"). Prometheus only decides an alert is firing; **Alertmanager** (a new container) sends it to Telegram through a bot, groups repeats, and sends "resolved" when it's fine again. Telegram needs the corporate proxy.

You need: a Telegram bot from @BotFather (token kept out of git) and your chat id.

## How to start / look
- Start everything: `docker compose up -d` in `09-monitoring/`
- Prometheus: http://localhost:9090 (Status → Targets)
- Grafana: http://localhost:3001 (admin / `GRAFANA_PASSWORD` from `.env`) → Dashboards → API overview; Explore → Loki → `{service="api"}`
