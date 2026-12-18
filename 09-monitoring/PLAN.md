# Project 9 — Monitoring and logging

**Goal:** Add Prometheus (metrics), Grafana (dashboards), and Loki (logs). Expose metrics from NestJS, and add exporters for Postgres and the server itself. Set up an alert, for example "API is down", sent to Telegram.
**You learn:** observability, which is a skill interviewers love to ask about.
**Done when:**
- [x] a Grafana dashboard shows requests per second, errors, CPU, and DB connections
- [x] the api's container logs are searchable in Grafana (Loki)
- [x] stopping the api sends an "API is down" message to Telegram, and a "resolved" one when it's back

> From project 8: the stack runs on a server with HTTPS, CI deploys it, backups run from cron. But every problem so far was found BY HAND: `docker compose logs`, `ps`, `df -h`, after someone noticed the site was down.
> Problem now: the system should tell US first. What is it doing right now (metrics), what did it say (logs), and who gets woken up (alerts)?
> Starting code = a copy of `08-deploy-vps/` (without `node_modules`/`dist`/docs, `.env` copied, still git-ignored).
> Where it runs: on my PC with Docker Compose (the dev stack + a new `docker-compose.monitoring.yaml`). No VPS needed; the same files would work on one. The local VM `vps` from project 8 is not needed (decide: delete it, or keep it as a second "server" to monitor).
> Three pillars: **metrics** = numbers over time (cheap, good for dashboards + alerts), **logs** = text events (good for "what exactly happened"), **traces** = one request's path through services (not in this project; good to know it exists).
> Tools: Prometheus PULLS metrics (it calls `/metrics` on every target every few seconds). Grafana only DRAWS; it stores nothing itself. Loki stores logs; an agent (Grafana Alloy; Promtail is retired) reads the container logs and pushes them to Loki. Alertmanager sends the alerts Prometheus fires.
> ⚠️ Corporate proxy: Alertmanager must reach `api.telegram.org` through the proxy (`proxy_url`), and may need the MIA CA.
> Claude writes the Nest code and new config files; I explain them and run the infra commands.
> Method: Explain-it, not memorize. Quiz labels: 🧪 = made-up scenario · 📄 = about our real files (file:line given).

Every step ends with 🔨 mini break-it(s): Claude quietly breaks one thing and gives only the symptom. Keep the files closed until you've looked (Prometheus `/targets`, Grafana Explore, `docker compose ps/logs`, `curl`).

---

## Step 0 — Warm-up (no notes) ✔
- 3 recall questions in chat: 2 from project 8, 1 open `REVIEW.md` item. Update streaks.

## Step 1 — A `/metrics` endpoint in the api ✔
- Concept: the app counts things itself and shows them as plain text at `/metrics` (Prometheus format). Types: **counter** (only goes up: requests, errors), **gauge** (up and down: memory, open connections), **histogram** (how long things took, in buckets). Labels split one metric (`method`, `route`, `status`). `prom-client` also gives default Node metrics (CPU, memory, event loop).
- 🤔 Predict: `http_requests_total` is a counter and shows 5000. The api restarts. What does it show now, and is that a problem for a "requests per second" graph?
- Claude adds `prom-client`, a metrics module (request counter + duration histogram) and `GET /metrics`. I `curl` it and read the output.
- [x] ✅ Checkpoint: `curl localhost/api/metrics` (or the api port) shows `http_requests_total` growing after a few requests. Why: why a counter + `rate()` instead of the app calculating "requests per second" itself?
- 🔨 Mini break-it: api restarted → the two counted requests vanished from `/metrics`. ✔ (with a hint)

## Step 2 — Prometheus scrapes it ✔
- Concept: `prometheus.yml` = a list of jobs/targets + `scrape_interval`. Prometheus calls each target, stores the numbers with a timestamp (a time series). Its UI: **Status → Targets** (UP/DOWN + last error), and a query box for **PromQL**. `up` = 1/0 per target, made by Prometheus itself.
- 🤔 Predict: we run 2 api copies behind nginx. If Prometheus scrapes `http://nginx/api/metrics`, what is wrong with the numbers it gets?
- New `docker-compose.monitoring.yaml` with `prometheus` + `prometheus/prometheus.yml`, open the UI, look at Targets, try `up`, `http_requests_total`, `rate(http_requests_total[1m])`.
- [x] ✅ Checkpoint: the api target is UP and `rate(...)` shows traffic I create with a `curl` loop. Why: pull instead of push, what does Prometheus learn for free from a failed scrape?
- 🔨 Mini break-it: Prometheus UI hangs → container paused. ✔ (no hint)

## Step 3 — Exporters: Postgres and the host ✔
- Concept: Postgres and Linux don't speak Prometheus. An **exporter** = a small program next to them that translates: `postgres-exporter` (connections, DB size, locks), `node-exporter` (CPU, RAM, disk, network of the HOST; needs host `/proc` + `/sys` mounted). Each is one more scrape target. (cAdvisor = per-container numbers; good to know.)
- 🤔 Predict: node-exporter runs in a container. Without any mounts, WHOSE CPU and disk does it report?
- Add both exporters + scrape jobs, a read-only monitoring user for Postgres, find `pg_stat_activity_count` and `node_filesystem_avail_bytes`.
- [x] ✅ Checkpoint: 3+ targets UP; I can show DB connections and free disk in PromQL. Why: why a separate DB user for the exporter?
- 🔨 Mini break-it: `pg_stat_activity_count` empty → exporter's DB password changed in Postgres. ✔ (no hint)
- 🔨 Mini break-it: node target DOWN while the container is `Up` → container off the compose network. ✔ (with hints)

## Step 4 — Grafana dashboard ✔
- Concept: Grafana = a UI over data sources (Prometheus now, Loki later). Dashboard = panels, each panel = one query. Provisioning = data sources + dashboards as FILES in git (not clicked together and lost with the volume). The four numbers to watch: rate, errors, duration (RED) + resources.
- 🤔 Predict: the Grafana container is deleted and recreated. Which of these survive: a dashboard clicked in the UI, a provisioned one, the metrics themselves?
- Add `grafana` with a provisioned Prometheus data source, build panels: requests/s, error % (5xx), p95 duration, CPU, memory, DB connections. Export the dashboard JSON into the repo.
- [x] ✅ Checkpoint: the dashboard shows all four "Done when" numbers and reacts to a `curl` loop. Why: why p95 and not the average?
- 🔨 Mini break-it: `DB connections` panel stops → postgres-exporter stopped. ✔ (with hints)

## Step 5 — Logs with Loki ✔
- Concept: so far logs = `docker compose logs` on ONE machine, gone with the container. Alloy (the agent) reads every container's stdout via the Docker socket, adds labels (`service`, `container`), pushes to Loki. Loki indexes only the LABELS, not the text → cheap. Query language LogQL: `{service="api"} |= "error"`. Apps should log to stdout, ideally JSON (one event per line).
- 🤔 Predict: the api logs to a file inside its container instead of stdout. What does Loki see?
- Add `loki` + `alloy` + configs, Loki data source in Grafana, Explore: all api logs, only errors, logs next to the metrics graph for the same time range.
- [x] ✅ Checkpoint: I trigger a 500 and find its log line in Grafana by label + text. Why: why few labels (service) and NOT a label per user id?
- 🔨 Mini break-it: no NEW api lines in Loki, old ones still there → alloy stopped. ✔ (no hint)

## Step 6 — Alert to Telegram ✔
- Concept: an alert rule = a PromQL expression + `for:` (how long it must be true, to skip blips). Prometheus only FIRES alerts; **Alertmanager** groups them, stops repeats, and sends them (Telegram, Slack, email). States: inactive → pending → firing → resolved. Alert on symptoms users feel (down, error rate, disk almost full), not on every number.
- 🤔 Predict: the rule is `up{job="api"} == 0` with `for: 1m`, scrape every 15s. I stop the api for 30 seconds. Does Telegram get a message?
- Telegram bot (BotFather) + chat id, `alertmanager` + config (token from a file, never in git; proxy), rules file: ApiDown, HighErrorRate, DiskAlmostFull. Stop the api and wait.
- [x] ✅ Checkpoint: "API is down" arrives in Telegram, and "resolved" after the api is back. Why: what is `for:` protecting me from, and what does it cost?
- 🔨 Mini break-it: ApiDown firing, Telegram silent → alertmanager stopped. ✔ (no hint)
- 🔨 Mini break-it: firing, Telegram silent, alertmanager Up → off the network. ✔ (1 hint: read the sender's logs)

## Step 7 — Keep it private + CI ✔
- Concept: `/metrics`, Prometheus and Grafana show internals (routes, versions, load) and Prometheus has no login → never public (R37, R85). nginx blocks `/api/metrics` from outside, monitoring ports bound to `127.0.0.1` or not published, Grafana admin password from `.env`. Retention (`--storage.tsdb.retention.time`) so the disk doesn't fill up (project 8, disk full). Monitoring the monitoring: who tells me Prometheus is down?
- 🤔 Predict: Prometheus itself dies at night. Which of my alerts fires?
- Lock it down, set retention, point `ci.yml` at `09-monitoring/` (tests + build + smoke still green; the monitoring stack is not part of the smoke test).
- [x] ✅ Checkpoint: from outside `/api/metrics` is refused, Prometheus still scrapes it inside, CI is green on `09-monitoring/`. Why: why can Prometheus still reach `/metrics` when nginx blocks it?
- 🔨 Mini break-it: Telegram silent + metric panels empty, logs fine → Prometheus stopped. ✔ (no hint; logs-vs-metrics why ✗)

## Step 8 — Break it ✔
- Claude breaks things one at a time, gives only the symptom (from ROADMAP): a target shows DOWN in Prometheus, a dashboard with no data, an alert that never fires.
- Loop: symptom → look (Targets page + last error, Grafana query inspector, Prometheus Alerts page, Alertmanager UI + logs) → guess → test → fix → explain.
- [x] ✅ Checkpoint: all three found and explained.

## Step 9 — Explain-it run ✔
- Walk through the whole path: api counts → `/metrics` → Prometheus scrape → PromQL → Grafana panel; container stdout → Alloy → Loki → Explore; rule → pending → firing → Alertmanager → Telegram. For each part say WHAT it does, WHY it's there, WHAT breaks without it. Plus 2–3 "what would you reach for when X?" questions. Lookups are fine.
- [x] ✅ Checkpoint: every part explained; only wrong ideas / unknown features → `REVIEW.md`.

## Step 10 — Cleanup + cheat sheet ✔
- Stop the stack, remove volumes I don't need, revoke the Telegram bot token if unused. `CHEATSHEET.md` as questions; I answer, Claude puts 💡 suggestions in the file.
- [x] ✅ Checkpoint: "Done when" boxes ticked, Summary written, ROADMAP row updated.

---

## Notes / lessons learned
### Step 0
- Mistake: Q1 (R85 ✗): said Grafana on `3000:3000` is safe because ufw doesn't allow 3000. A published Docker port skips ufw (Docker's own iptables rules come first) → reachable. No `ports:` or `127.0.0.1:3000:3000`.
- Q2 (R93, half): recreate ✓ (`up -d` alone is enough, no `down`), and good catch that a volume can keep the old password (Grafana stores the admin password in its DB at FIRST start, like Postgres). Missing: `restart` = the SAME container, its env was fixed at creation.
- Mistake: Q3 (R28 ✗): `exec node-exporter bash` → Alpine has no bash, use `sh`. Also `apk` not `apt`, musl not glibc, no curl by default.
### Step 1
- Q from warm-up: "if Docker opens ports itself, why allow 80/443 in ufw?" → for nginx in Docker those two rules really change nothing. ufw protects what runs ON THE HOST: sshd (22), Certbot `--standalone` (80), anything installed without Docker, and the default deny for all of it. And `restart` ✓ now: same container, old config.
- Mistake: predict: said the counter keeps counting after a restart. It is in the process's memory → 0 again; `rate()` handles the reset (R105).
- Claude wrote: `prom-client` added, `api/src/metrics.ts` (registry, default Node metrics, `http_requests_total` counter, `http_request_duration_seconds` histogram, middleware that labels by route PATTERN), `api/src/metrics.controller.ts` (`GET /metrics`), one `app.use(metricsMiddleware)` line in `main.ts`. Build, lint, test green on the host; not yet run in Docker (Docker Desktop was off).
- Checkpoint ✓ (2026-11-27): `/users` 200 and `unmatched` 404 each counted once. User noticed by himself that `/api/metrics` is PUBLIC through nginx (fixed in Step 7). The "why rate()" question was unclear to him (not a mistake) → explained: the app only adds 1; Prometheus picks the window later; a missed scrape loses nothing.
- 🔨 Mini break-it (`docker compose restart api`): needed the hint "where does the counter live + compare STATUS in `compose ps`" → api `Up 5 minutes`, the rest longer → restarted → counters in memory start at 0 (R105 again, streak stays 0). Also visible in `/metrics` itself: `process_start_time_seconds`.
### Step 2
- Predict ✓: behind nginx each scrape lands on a different copy, and every copy has its OWN counter → the numbers jump. So Prometheus scrapes each copy directly.
- Claude wrote: `docker-compose.monitoring.yaml` (prometheus v3.5.0, UI on `127.0.0.1:9090`, `promdata` volume) + `prometheus/prometheus.yml` (jobs `prometheus` and `api`; `dns_sd_configs` → one target per api copy).
- Checkpoint ✓ (2026-11-27): 2 targets up, `rate(http_requests_total[1m])` ≈ 1.6/s during a curl loop. Confusion: read the `status="304"` line (0, old browser requests) instead of the `status="200"` one: every label combination is its OWN series with its own rate.
- Mistake: checkpoint why: "when Prometheus is down no data is shown". The point of PULL: Prometheus calls the target, so a failed scrape itself is information → `up` = 0 for that target, without the (dead) app having to report anything (R106).
- 🔨 Mini break-it (`docker compose pause prometheus`): found `Up (Paused)` alone, no hint → `unpause` (R52 ✓, streak 2 → Mastered).
### Step 3
- Predict ✓: without mounts node-exporter reports its OWN container's view (disk, network). So it gets the host's `/` mounted read-only + `pid: host`. Note: exporters are their own services, not something run inside the api container. On Docker Desktop the "host" is Docker Desktop's Linux VM, not my real PC (on a real server = the server).
- Claude wrote: `postgres-exporter` + `node-exporter` services, scrape jobs `postgres` (9187) and `node` (9100), `EXPORTER_PASSWORD` in `.env.example`.
- Checkpoint ✓ (2026-11-27): 4 targets up (`api`, `prometheus`, `postgres`, `node`); `pg_stat_activity_count` = 24 series (one per database + state), `node_filesystem_avail_bytes` = 9 (one per filesystem).
- Checkpoint why: asked "why does the exporter need pg at all?" → it has no other source: it LOGS IN to Postgres and runs SELECTs on the statistics views (`pg_stat_activity`, `pg_stat_database`), then prints the result as `/metrics`. Own user = least privilege: `pg_monitor` can read statistics, not the tables; the app's user can read and delete all data (R107).
- Question (good one): shouldn't `CREATE USER exporter` be scripted? Yes: init script in `/docker-entrypoint-initdb.d` (runs once on an empty DB) or a provisioning tool; not a TypeORM migration (password in git). `pg_monitor` = built-in read-only role for statistics, no insert/update, not even SELECT on my tables.
- 🔨 Mini break-it 1 (`ALTER USER exporter PASSWORD ...` in Postgres): found `password authentication failed` in the exporter's logs, saw `.env` was right → "someone changed it in the DB" ✓ no hint. Lesson: the TARGET stayed UP (the exporter itself answers), only `pg_up` = 0 → `up` = 1 does not mean the thing behind an exporter is fine.
- Question: how does Prometheus know where to connect? → `prometheus.yml` `scrape_configs` targets (`node-exporter:9100`), service names resolved by Docker's DNS on the shared network; plain HTTP GET `/metrics`, it never reads logs.
- Mistake: 🔨 Mini break-it 2 (`docker network disconnect`): no idea at first; then guessed "node-exporter has no `ports:`" (not needed between containers, R108). Good own clue: the PORTS column in `compose ps` was empty (normally `9100/tcp`). With the `docker inspect ... .NetworkSettings.Networks` hint → "not in the same network" ✓. Fix: `up -d --force-recreate node-exporter`.
### Step 4
- Predict (2 of 3): metrics survive ✓ (they live in Prometheus, Grafana only draws), clicked charts get deleted ✓ (only if `/var/lib/grafana` has no volume). Skipped the provisioned one: a file in git, reloaded on every start, always survives.
- Claude wrote: `grafana` service (`127.0.0.1:3001`, `grafanadata` volume), `grafana/provisioning/datasources/prometheus.yml` (fixed uid `prometheus`), `grafana/provisioning/dashboards/dashboards.yml` (loads every JSON in `grafana/dashboards/`), `GRAFANA_PASSWORD` in `.env.example`.
- I built 6 panels in the UI (queries given, syntax is lookup): `sum(rate(http_requests_total[1m]))`, errors % with `{status=~"5.."}`, `histogram_quantile(0.95, sum by (le) (rate(..._bucket[1m])))`, CPU %, memory %, `sum(pg_stat_activity_count)`. Without `sum()` = one line per route + status + copy.
- Predict ✓: errors % with no 5xx yet = "No data", not 0 (a counter series is only born on its first increment). `docker compose stop postgres` → `/api/health` 503 → the panel climbs; falls back ~1 min after (`[1m]` window).
- Checkpoint ✓ (2026-11-30): exported the JSON → `grafana/dashboards/api-overview.json` (Claude set title + fixed uid `api-overview`). For a while there were 2 "API overview": the clicked one (in the volume) and the provisioned one (from the file). Destroy test: `compose rm -sf grafana` + `docker volume rm 09-monitoring_grafanadata` + `up -d` → the dashboard is still there.
- Checkpoint why: p95, not average: 99 requests at 10 ms + 1 at 5 s → average 60 ms describes nobody and hides the slow one (10 ms is the typical/median value, not the average).
- Mistake: 🔨 Mini break-it (`docker compose stop postgres-exporter`): first "3 panels broken": 2 of them were only my stopped `curl` loop (no traffic → `0 / 0` = NaN → empty panel, not a fault). Read an OLD exporter log line (07:03 UTC = my own `stop postgres` test): check the timestamp before trusting a log. Guessed "not the same network", then "ports are not published" (R108 again: `ports:` is only for the host). With the hint "who is missing in `compose ps`" → exporter exited ✓. Order to look: is it running (`ps`) → then logs → then network.
- Break-it why ✓: Prometheus never talks to Postgres, only to the exporter in between; exporter down → no new `pg_*` samples although Postgres is fine. `/targets`: job `postgres` DOWN (opposite of Step 3's break: there the target was UP and `pg_up` = 0). Stopped vs crashed: exit code in `ps -a`, last log lines, `docker events`.
### Step 5
- Mistake: Predict ✗ (R109): answered WHAT is in a log line (timestamp, route, status), not what Loki sees. Answer: NOTHING. `docker compose logs` and Alloy both read only the container's stdout/stderr; a file inside the container is invisible to both and dies with the container.
- Claude wrote: `loki` + `alloy` services, `alloy/config.alloy` (discover containers → labels `service` + `container` → read stdout → push to Loki), `grafana/provisioning/datasources/loki.yml`.
- First query `{service="api"}` = "No logs volume": nothing broken, the api only logged at startup (2 h earlier) and Explore shows the last 1 h. Check the TIME RANGE before the pipeline. Claude added `api/src/request-logger.ts`: one JSON line per request on stdout (level, method, path, status, ms), `/metrics` skipped.
- Checkpoint ✓ (2026-11-30): `stop postgres` → 503s → found with `{service="api"} |= "error"` and `{service="api"} | json | status >= 500`. `|=` is only a text search (like grep; matches because the logger writes `"level":"error"`), `| json` really parses the fields.
- Mistake: Checkpoint why ✗ (R110): "user_id as a label → all should be good". No: one stream per label combination → 100,000 streams, index explodes. Few fixed labels; endless values stay in the text.
- 🔨 Mini break-it (`docker compose stop alloy`): went straight to `compose ps` → "alloy is exited" ✓ no hint (the order learned in Step 4's break-it: is it running → logs → network).
- Mistake: break-it why ✗ (R111): "if lost they won't be connected to prom" → logs never go to Prometheus (two separate pipelines, only Grafana reads both). Checked in Loki: a steady 288 lines/min straight through the Alloy restart, no gap. Docker keeps the stdout on disk, Alloy continues from its saved position.
### Step 6
- Mistake: Predict ✗ (R112): "api down 30 s, `for: 1m` → Telegram gets it". No: true → PENDING; must stay true the whole 1 min to FIRE. Back after 30 s → inactive, nothing sent. Also asked what `up{job="api"} == 0` is: a PromQL condition on the `up` metric (Prometheus makes it itself: 1 = scrape ok, 0 = failed), not a log check.
- Claude wrote: `prometheus/rules/alerts.yml` (ApiDown, HighErrorRate, DiskAlmostFull), `rule_files` + `alerting` in `prometheus.yml`, `alertmanager/alertmanager.yml` (Telegram, `bot_token_file`, `send_resolved`, proxy + MIA CA), `alertmanager` service. Token + CA copy git-ignored.
- Lesson: "No rules found" after `up -d`: Prometheus reads its config only at START; `up -d` doesn't recreate an unchanged service → `restart prometheus` (or `kill -HUP`).
- Lesson (Claude's bug): CA mounted from `/usr/local/share/...` → "is a directory": Docker Desktop's VM can't see that host path and mounts an empty dir instead. Fix: copy the CA next to the config.
- Lesson: why `absent(up{job="api"} == 1)` and not `up{job="api"} == 0`: didn't know (new idea). The api target comes from DNS; stopped container → no DNS answer → target gone → NO `up` series at all → `== 0` returns nothing → never fires. An alert must also fire when the data is MISSING.
- Checkpoint ✓ (2026-12-18): api stopped → ApiDown pending → firing → 🔥 in Telegram; api started → ✅ RESOLVED. Why: protects ✓ ("it can restart by itself, 1 min down = a real issue"); cost ✗ "idk" (R112 again): every real outage is reported at least `for:` late (down at 10:00 → message ~10:01+, plus scrape + group_wait). Too long `for:` = slow alerts; too short = noise people learn to ignore.
- 🔨 Mini break-it 1 (`docker compose stop alertmanager`): ApiDown firing in Prometheus, nothing in Telegram → found "alertmanager was down" ✓ no hint. Why ✓: Prometheus only decides, Alertmanager delivers. Asked: how does it send only once? Prometheus re-sends the firing alert every ~15s; Alertmanager keeps a notification log (what it sent per group) and repeats only after `repeat_interval` (4h). The log is saved in `--storage.path` (volume `amdata`) → a restart doesn't re-send; without the volume it would.
- 🔨 Mini break-it 2 (`docker network disconnect` alertmanager): firing, alertmanager Up, Telegram silent. First read alertmanager's logs (normal startup), asked for a hint → Prometheus logs: `lookup alertmanager on 127.0.0.11:53: no such host` → guessed "not on the same network" ✓, confirmed with `docker inspect ... .NetworkSettings.Networks` (R108 family, streak +1). Fix: `up -d --force-recreate alertmanager`. Lesson: when the receiver's logs are quiet, read the SENDER's logs.
### Step 7
- Predict ✓: "Prometheus is the main source" → NONE of my alerts fires; Prometheus evaluates the rules, so it can't report its own death. Fix exists (not built): a Watchdog alert that always fires → an external dead-man's switch (e.g. Healthchecks.io) pings me when it STOPS arriving, or a second Prometheus watching the first.
- Claude wrote: `location ^~ /api/metrics { deny all; }` in all 3 nginx configs, Prometheus retention 15d / 2GB, `ci.yml` → `09-monitoring/` + a smoke step "/api/metrics through nginx = 403".
- Checkpoint ✓ (2026-12-18): `/api/metrics` → 403, `/api/users` → 200, all 4 targets UP, CI `ci-09` green (incl. the 403 smoke step). Why ✓: Prometheus scrapes `api:3000` directly on the Docker network; nginx is only the public door and is never on that path.
- 🔨 Mini break-it (`docker compose stop prometheus`): Telegram silent all night + Grafana metric panels empty → "PROME was down" ✓ no hint. Why 1 ✓: Alertmanager only sends what Prometheus pushes; dead Prometheus = silence that looks like "all fine". Why 2 ✗ (R111 again): "logs should not have worked either". Logs never go through Prometheus: stdout → Alloy → Loki → Grafana. Two separate pipelines; only Grafana reads both.
### Step 8
- Break 1 (node target → port 9101 in `prometheus.yml`): CPU panel empty → found "different port for node exporter" ✓, but via the editor's git diff (the change showed). User asked: commit file breaks so the diff doesn't give them away. Tool path: Targets page → `node` DOWN, endpoint `node-exporter:9101`, error "connection refused" → `docker compose ps` / `logs node-exporter` show it listens on 9100 → the scrape config points at the wrong port.
- Break 1 why ✓: CPU comes only from node-exporter; requests/errors come from the api's `/metrics`, DB connections from postgres-exporter → each panel depends on its own target.
- Break 2 (Grafana's Prometheus data source → `prometheus:9091`): every metric panel empty, Prometheus UI fine, Loki fine → asked how to check Grafana↔Prometheus, found "9091" in Connections → Data sources ✓. Why ✗ "idk" → explained: walk the chain Prometheus → data source → panel; Prometheus OK + Grafana OK (Loki works) → only the link between them is left. Also: error% and p95 panels are EMPTY with zero traffic (no 5xx series, no requests in the window) — not a bug.
- Break 3 (ApiDown expr → `up{job="api"} == 0`): api stopped, no Telegram. Asked "where is api in the targets?" (good clue: GONE, not DOWN), `up{job="api"}` = "no data", found the line but read it as "job api and up is 0" and couldn't give the fix ✗ (R113). Fix: `absent(up{job="api"} == 1)`.
### Step 9
- Part 1 (metrics): metrics.ts/controller/scrape config/exporters/Grafana mostly ✓; exporters "translate into what Prometheus reads, scraped like /api/metrics" ✓. Said metrics.ts "initializes Prometheus" (no: prom-client inside the api; Prometheus is its own container). Kept calling metrics "logs" and skipped "what's the difference" twice (R111 again) → explained: /metrics = current NUMBERS (one running total per label combo, never a list of requests); log = one text line per event. "/metrics deleted → what on Targets?" skipped → api DOWN, "server returned HTTP status 404"; request panels empty; logs fine (Loki reads stdout ✓).
- Part 2 (logs) ✓: middleware → stdout → Alloy (docker.sock: lists containers + reads stdout) → Loki (indexes only the labels we choose) → Grafana. `| json` explained (parses fields → numeric compare; `|=` is grep).
- Part 3 (alerts): Alertmanager config ✓, proxy ✓. Mistake ✗ (R114): "Alertmanager decides the states" → no: PROMETHEUS reads `alerts.yml`, evaluates `expr` + `for:` (inactive → pending → firing); Alertmanager only groups/dedups/sends. Didn't know the `alerting:` block (= where Prometheus sends firing alerts; without it alerts fire in Prometheus' UI only). `ca_file` = trust the MIA CA the proxy re-signs with; on a normal VPS drop both.
- Reach-for: slow but 0% errors → p95 ✓; failed requests of one user yesterday → logs in Grafana (Loki), time range + search ✓ (query: `{service="api"} | json | status >= 400 |= "<id>"`; our logger doesn't write user ids yet); 3 AM disk alert, mute 2 h without editing rules → "idk" ✗ (R115): Alertmanager **silence** (UI :9093 → New silence, matcher `alertname="DiskAlmostFull"`, duration 2h; or `amtool silence add`).
- Checkpoint ✓ (2026-12-18): all three pipelines walked through.
### Step 10

- Cheat sheet checked (2026-12-18, user tired → Claude wrote the answers as `> 💡 Answer:` lines): 2 ✓ (Q3, Q15), 18 needed work + empty commands table. REVIEW: R32, R34, R38, R39, R84, R105, R107, R109–R115 reset/noted; new R116–R120.

---

## Summary
Finished 2026-12-18. The stack from project 8 now tells us first, instead of us finding problems by hand with `logs` / `ps` / `df -h`. All of it runs locally with Docker Compose (`docker-compose.monitoring.yaml` on top of the app's files).
- **Metrics:** the api counts requests and their duration with `prom-client` (labels = method, route PATTERN, status) and shows them on `/metrics`. Prometheus PULLS every 15s: the api (found by DNS, one target per copy), `postgres-exporter` (own read-only `pg_monitor` user) and `node-exporter` (host CPU, RAM, disk). Retention 15d / 2GB.
- **Dashboard:** Grafana, provisioned from git: requests/s, error %, p95 latency, CPU, RAM, DB connections. Grafana only draws, it stores no metrics.
- **Logs:** the api writes one JSON line per request to stdout; Alloy reads every container's stdout through the Docker socket, labels it (`service`, `container`) and pushes to Loki; searched in Explore with LogQL (`|=` = grep, `| json` = real fields).
- **Alerts:** Prometheus evaluates `ApiDown` (`absent(up{job="api"} == 1)`, 1m), `HighErrorRate` (5xx > 5%, 2m) and `DiskAlmostFull` (< 10%, 5m) and pushes firing ones to Alertmanager, which groups, dedups and sends them (and "resolved") to Telegram through the corporate proxy. Token in a git-ignored file.
- **Private:** nginx returns 403 for `/api/metrics`; Prometheus, Grafana and Alertmanager listen on `127.0.0.1` only; CI (`ci-09`) checks the 403 in its smoke test.

Biggest lessons: metrics = numbers over time, logs = one line per event, two separate pipelines that only meet in Grafana; Docker only sees stdout; few labels, never one per user; `for:` trades noise for delay; a stopped api is a MISSING series, not 0, so alert with `absent()`; Prometheus decides, Alertmanager delivers, and nobody tells you when Prometheus itself dies; "no such host" = network/DNS, "connection refused" = nothing listening on that port; when the receiver is silent, read the sender's logs.

Weak spots → REVIEW: R105–R115 (counter reset, pull/`up`, exporter login, off-network, stdout only, cardinality, metrics vs logs (3×), `for:`, missing series, who evaluates rules, silences).

**Next topic suggestion:** project 10 splits the app into a few services and runs them on Kubernetes (local cluster: kind/k3d/minikube). Much of this project maps 1:1: liveness/readiness probes instead of healthchecks, Services + DNS instead of compose networking, and the same Prometheus/Grafana/Loki stack (kube-prometheus-stack) with pods found by service discovery, which is exactly the "targets come and go" lesson from `absent()`.
