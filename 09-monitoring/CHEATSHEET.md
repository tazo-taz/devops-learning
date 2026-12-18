# Cheat sheet — Monitoring and logging

> My own answers, written after the project, then checked.
>
> 🧪 = made-up scenario (didn't happen in our setup) · 📄 = about our real files (file + line given, open it)
>
> Exact commands may be looked up. What counts is the idea: what to check, and why.

## Metrics (Prometheus + exporters + Grafana)
1. 🧪 A teammate wants the api to calculate "requests per second" itself and show only that number on `/metrics`. Why do we expose a counter that only goes up and let Prometheus do `rate()` instead? What happens to the counter, and to the graph, when the api restarts?
   - we should create a counter of prometeuse and add that in middleware that will do all that stuff also we should not be having this in memory forever, we should have prome service which fetches data from api and even on restart data will stay in prometeus
     > 💡 Answer: The api only adds +1 (cheap, nothing lost between scrapes); Prometheus stores each sample with a time and `rate()` picks ANY window later (1m, 5m, 1h). A self-made "per second" number needs a fixed window and loses what happens between scrapes. On restart the counter is in memory → back to 0; `rate()` detects the drop (counter reset) and the graph continues without a fake negative spike.
2. 📄 `api/src/metrics.ts:31-33` labels each request with the route PATTERN (`/users/:id`). Someone changes it to the real URL (`/users/123`) "to see more detail". Weeks later Prometheus is slow and uses a lot of memory. Why?
   - idk
     > 💡 Answer: Every distinct label value = its own series. Real URLs (`/users/1`, `/users/2`, … plus bots' random paths) → millions of series, each with its own memory and index entry → Prometheus slow and huge. Labels = few fixed values (route pattern); endless values belong in logs.
3. 🧪 You run 3 copies of the api behind nginx and point Prometheus at `http://nginx/api/metrics`. The request graph jumps up and down. Why, and how does our `prometheus/prometheus.yml:25` avoid it?
   - it jumps because every api has different resulst and that's why we should have different copies of that and that will fix it
4. 🧪 The `postgres` target is UP on the Targets page, but the DB connections panel is empty and `pg_up` is 0. What is broken: the exporter or Postgres? Where do you look first?
   - idk
     > 💡 Answer: Postgres (or the exporter's login to it). Target UP = the EXPORTER answers its `/metrics`; `pg_up` 0 = the exporter can't query Postgres. Look first at `docker compose logs postgres-exporter` (e.g. `password authentication failed`, `connection refused`), then is postgres running/healthy.
5. 🧪 Someone deletes the Grafana container AND its `grafanadata` volume. What is lost, and what comes back by itself after `up -d`? Where do the metrics live?
   - if we have exported dashboard it will easily be restored, metrics are not here, it justs read from source so not many things is lost
     > 💡 Answer: Our dashboards + data sources come back by themselves: they're provisioned from git (`grafana/provisioning`, `grafana/dashboards`). Lost: things clicked in the UI only (dashboards not saved to git, users, changed admin password, prefs). Metrics live in Prometheus (`promdata`), logs in Loki: nothing of that is lost.

## Logs (Alloy + Loki)
6. 🧪 A new service writes its logs to `/var/log/app.log` inside its container. In Grafana Explore the service has no logs at all. Why, and what should the service do instead?
   - so alloy is the one who pushes to loki then loki stores and index it
     > 💡 Answer: Docker (and so Alloy) only sees the main process's stdout/stderr. A file inside the container is invisible to `docker logs` and to Alloy, and dies with the container. Fix: log to stdout (ideally one JSON line per event).
7. 🧪 Alloy crashed for 10 minutes at night. Are those 10 minutes of api logs missing in Loki? And do the Prometheus graphs show a gap for that time?
   - yes 
     > 💡 Answer: No gap in either. Docker keeps every container's stdout in its log file on disk; Alloy saved its read position and continues from there after the restart. Prometheus has nothing to do with logs, so its graphs are untouched (two separate pipelines).
8. 🧪 Write a LogQL query for "all 5xx answers of the api in the last hour". Why is `| json | status >= 500` better than `|= "500"`?
   - no
     > 💡 Answer: `{service="api"} | json | status >= 500` with the time range "last 1 hour". `| json` parses each line into fields → `status` is a real number you can compare. `|= "500"` is text search: it also matches `"ms":500` or `/orders/500`, and misses 502 / 503 / 504.
9. 📄 `docker-compose.monitoring.yaml:85` mounts `/var/run/docker.sock` into Alloy (read-only). Why does Alloy need it, and why is giving a container the Docker socket a big decision, even with `:ro`?
   - this is for alloy to listen dockers stdouts
     > 💡 Answer: Half: yes, Alloy uses the Docker API (socket) to list containers (labels) and read their logs. Big decision: the socket = full control of Docker = root on the host. `:ro` only protects the socket FILE, not the API behind it: whoever owns that container can `docker run -v /:/host …` (same as the docker group, R84).

## Alerts (rules + Alertmanager + Telegram)
10. 🧪 A teammate adds the rule `rate(http_requests_total{status=~"5.."}[5m]) > 0` with no `for:`. What will your Telegram look like the next week? What two things would you change in the rule?
    - idk
     > 💡 Answer: Telegram spam: ONE 5xx anywhere makes it true → fire, resolve, fire again all week → people mute the bot. Change: (1) a RATIO with a threshold (5xx / all requests > 5%) instead of `> 0`, (2) a `for:` (e.g. 2–5m) so short blips don't page.
11. 🧪 A new `worker` service is scraped with a fixed `static_configs` target (not DNS like our api). Is `up{job="worker"} == 0` a working "WorkerDown" rule there? Why is it different from our api (📄 `prometheus/rules/alerts.yml:11`)?
    - so it means that, when it cant find it it wont returns as a errirm when with absent then it will make it red color error
     > 💡 Answer: Yes, there it works: a static target never disappears, so when the worker is down the scrape fails and `up{job="worker"}` exists with value 0 → `== 0` matches. Our api target comes from DNS: stopped container → no DNS answer → target gone → NO series → `== 0` returns nothing → that's why we need `absent(up{job="api"} == 1)`.
12. 🧪 The Prometheus Alerts page shows `ApiDown` FIRING, but nothing arrives in Telegram. Name the hops from Prometheus to your phone in order, and what you'd check at each one.
    - i would check if correct prometeus is running and logs also
     > 💡 Answer: Prometheus (rule firing ✓) → `alerting:` block points at `alertmanager:9093` → Prometheus logs (`Error sending alerts`: no such host / refused) → Alertmanager running + on the network (`compose ps`, `inspect`) → Alertmanager UI shows the alert? (not silenced?) → Alertmanager logs (notify errors: proxy, CA, bad token/chat id) → Telegram.
13. 🧪 Tonight you run a 30-minute DB migration and you KNOW `ApiDown` will fire. How do you keep Telegram quiet without touching the rule files? What's the risk if you set it for 8 hours "to be safe"?
    - i would open alertmanager and make it silence for certain status
     > 💡 Answer: Silence ✓ (UI :9093, matcher `alertname="ApiDown"`, 30–45 min, comment). Risk of 8 h: if the api REALLY breaks after the migration, that alert stays muted all night. Keep silences short and specific.
14. 📄 `alertmanager/alertmanager.yml:7` has `repeat_interval: 4h`. An alert stays firing for 9 hours. Roughly how many Telegram messages do you get? Halfway through, Alertmanager is restarted: do you get an extra one? (📄 `docker-compose.monitoring.yaml:27`)
    - 3, when it is restarted and started it means it will reset that 4hr
     > 💡 Answer: 3 ✓ (at 0 h, 4 h, 8 h). Restart: NO extra message and no reset: Alertmanager saves what it already sent (notification log) in `--storage.path` = the `amdata` volume, so it remembers after a restart. Only without that volume would it forget and send again.

## Keep it private
15. 📄 `nginx/default.conf:17` returns 403 for `/api/metrics`, but the Prometheus `api` target is UP. Is that a bug? Why not?
    - it because public /api/metrics is disabled but internally network can reach api's metric
16. 📄 `docker-compose.monitoring.yaml:8-9` sets two retention flags. What happens on a small VPS after a few months without them, and which alert of ours would warn you first?
    - it will get bigger and vps wont save new data, most likely memory will do because, when so sapce in ssd it will keep in ram right
     > 💡 Answer: Prometheus' data keeps growing until the DISK is full (nothing moves to RAM). Then Postgres can't write, Docker can't write logs, images can't pull: everything breaks at once (project 8). `DiskAlmostFull` (< 10% free for 5m) warns first. Retention = delete old data after 15d or above 2GB.

## Review from earlier projects
17. (R32) 🧪 After a few upgrades, `docker images` lists `prom/prometheus:v3.4.0` and `grafana/grafana:12.0.0` (old versions, tagged, not used by any container). You run `docker image prune`. Are they removed? What would remove them?
    - yes it would
     > 💡 Answer: No. `docker image prune` removes only DANGLING images (`<none>`, no tag). Tagged unused ones stay; `docker image prune -a` removes every image no container uses.
18. (R34) 📄 `docker-compose.monitoring.yaml:26` is `./alertmanager:/etc/alertmanager:ro`. Which side is on my PC and which is inside the container? What happens if Alertmanager tries to save its state into `/etc/alertmanager`, and where does it save it instead?
    - first is my pc second container, it is read only 
     > 💡 Answer: Sides + `ro` ✓. A write there fails ("read-only file system") → it would crash or lose its state. That's why it saves state in `--storage.path=/alertmanager`, a separate named volume `amdata` (read-write).
19. (R38) 🧪 You add a new npm package to the api, run `docker compose up -d --build` in dev, and the api crashes with `Cannot find module`. The image has the package. Why doesn't the container see it (📄 `docker-compose.dev.yaml:10`), and which flag fixes it without deleting the DB?
    - idk
     > 💡 Answer: `- /app/node_modules` is an ANONYMOUS volume: filled from the image only the first time, then reused on every recreate, so it hides the new image's `node_modules`. Fix: `docker compose up -d --build -V` (`--renew-anon-volumes`: new anonymous volumes, named ones like `pgdata` stay). NOT `down -v` (deletes the DB).
20. (R39) 🧪 You want the whole monitoring stack in ONE compose file with the app, but a plain `docker compose up` should start only the app; monitoring only when you ask. Which compose feature, and what command starts monitoring then?
    - -f monitoring ...
     > 💡 Answer: `-f` is the separate-files way (what we did). In ONE file it's **profiles**: `profiles: [monitoring]` on each monitoring service → plain `docker compose up` skips them; `docker compose --profile monitoring up -d` starts them.

## Commands I used
| Command | What it does |
|---------|--------------|
| `rate(http_requests_total[1m])` | 💡 requests per second, averaged over the last 1 min (per label combination) |
| `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[1m])))` | 💡 p95 latency: 95% of requests in the last minute were faster than this |
| `absent(up{job="api"} == 1)` | 💡 true when NO api target is up (value 0 or target missing): our ApiDown |
| `{service="api"} \| json \| status >= 500` | 💡 api log lines, parsed as JSON, only those with status ≥ 500 |
| `docker compose exec prometheus wget -qO- http://node-exporter:9100/metrics` | 💡 show the raw text Prometheus scrapes, fetched from inside the Docker network |
| `docker compose restart prometheus` | 💡 same container restarted → re-reads its config files (config is read only at start) |
| `docker compose up -d --force-recreate alertmanager` | 💡 delete + create a NEW container (fresh mounts, back on its networks) |
| `docker compose logs --tail 20 prometheus` | 💡 last 20 log lines of Prometheus (e.g. "Error sending alerts") |
| `docker inspect <container> --format '{{json .NetworkSettings.Networks}}'` | 💡 which Docker networks the container is attached to (empty = can't reach anyone by name) |
| `promtool check config prometheus.yml` | 💡 validate the Prometheus config + rule files before restarting |
| `amtool check-config alertmanager.yml` | 💡 validate the Alertmanager config |
| `curl -s -o /dev/null -w '%{http_code}' localhost/api/metrics` | 💡 print only the HTTP status code (here 403 = nginx blocks it) |
| `curl https://api.telegram.org/bot<TOKEN>/getUpdates` | 💡 messages the bot received → where we read our chat id |
