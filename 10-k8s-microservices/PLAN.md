# Project 10 — Microservices + Kubernetes

**Goal:** Split the app into 2–3 NestJS services (users, orders, notifications) that talk through RabbitMQ. Deploy them to a local Kubernetes cluster (minikube) with Deployments, Services, ConfigMaps, Secrets, an Ingress, and a StatefulSet for Postgres. Scale one service to 3 replicas.
**You learn:** the basics of Kubernetes, which most DevOps jobs ask for.
**Done when:**
- [ ] `kubectl get pods` shows every pod `Running` / `Ready`
- [ ] one command scales a service to 3 replicas (`kubectl scale ...`) and traffic reaches all 3
- [ ] creating an order through the Ingress makes the notifications service log a message (users → orders → RabbitMQ → notifications)

> From project 9: the stack runs with Docker Compose on ONE machine. Compose starts containers, but if the machine dies, everything dies; scaling = `--scale` by hand; a crashed container only restarts if `restart:` says so; healthchecks only MARK a container unhealthy (R31).
> Problem now: run the same thing on a CLUSTER that keeps it in the state I describe ("3 copies of orders, always"), heals itself, and rolls out new versions without downtime.
> Starting code = `services/users` = a copy of `09-monitoring/api/` (without `node_modules`/`dist`/`uploads`). Claude writes the new `orders` and `notifications` services and the YAML manifests in `k8s/`; I read and explain them and run the `kubectl` commands.
> Where it runs: minikube on my PC (docker driver = the whole "cluster" is one container). Same YAML works on a real cluster.
> Compose → Kubernetes map: service → **Deployment** (+ **Pod**s), `ports`/DNS name → **Service**, `environment` → **ConfigMap**, `.env` secrets → **Secret**, volume `pgdata` → **PersistentVolumeClaim**, healthcheck → **readiness/liveness probes**, nginx in front → **Ingress**, `migrate` one-shot → **Job**.
> ⚠️ Corporate proxy: the minikube node must pull images through `proxy.mia.gov.ge:3128` and trust MIA-ROOT-CA (`~/.minikube/certs/` + `--embed-certs`). Our own images get built on the host and loaded with `minikube image load` (no registry needed).
> 📘 Intro for beginners: `K8S-INTRO.md` (what k8s is, why, vs Docker/Compose, objects map). Written 2026-12-21 on request.
> Method: Explain-it, not memorize. Quiz labels: 🧪 = made-up scenario · 📄 = about our real files (file:line given).

~~Every step ends with 🔨 mini break-it(s).~~ Dropped 2026-12-21: I don't want mini break-its in this project (new to k8s). Steps' `🔨` lines are skipped.

---

## Step 0 — Warm-up (no notes) ✔
- 3 recall questions in chat: 2 from project 9, 1 open `REVIEW.md` item. Update streaks.

## Step 1 — A cluster on my PC
- Concept: a **cluster** = control plane (API server, scheduler, etcd = the "desired state" database, controllers) + worker **nodes** (kubelet runs the containers). `kubectl` only talks to the API server; it never starts containers itself. **Context** = which cluster `kubectl` is talking to (like `docker context`).
- 🤔 Predict: `kubectl` is installed but no cluster is running. What does `kubectl get pods` print?
- Install `kubectl` + `minikube`, put the MIA CA into `~/.minikube/certs/`, `minikube start` with the proxy env. Look around: `kubectl get nodes`, `kubectl get pods -A` (the control plane runs as pods too), `kubectl config get-contexts`.
- [x] ✅ Checkpoint: node `Ready`, system pods `Running`. Why: what does the control plane do that Docker Compose never did?
- 🔨 Mini break-it

## Step 2 — First Deployment: the users api
- Concept: **Pod** = smallest unit (one or more containers sharing an IP). You almost never create pods by hand: a **Deployment** says "N copies of this pod template", a **ReplicaSet** under it keeps that number. **Labels** + **selectors** are how objects find each other. Declarative: `kubectl apply -f` = "make it look like this file".
- 🤔 Predict: the Deployment says `replicas: 2`. I `kubectl delete pod` one of them. What do I see in `kubectl get pods` a few seconds later?
- Build the users image, `minikube image load`, Claude writes `k8s/users-deployment.yaml` (no DB yet: watch what happens). `kubectl apply`, `get pods -w`, `describe pod`, `logs`.
- [x] ✅ Checkpoint: I can explain the pod's state from `describe` + `logs`. Why: why a Deployment and not a bare Pod?
- 🔨 Mini break-it

## Step 3 — Postgres as a StatefulSet + a Secret
- Concept: **StatefulSet** = pods with a stable name (`postgres-0`) and their OWN disk each (`volumeClaimTemplates` → **PVC** → **PV**). Deployment pods are interchangeable, a database is not. **Secret** = key/values for passwords (base64 = encoding, NOT encryption). **Headless Service** gives each pod a DNS name.
- 🤔 Predict: I `kubectl delete pod postgres-0`. Is the data gone? What name does the new pod get?
- Claude writes `k8s/postgres.yaml` (Secret, Service, StatefulSet). Apply, `exec` into psql, insert a row, delete the pod, check the row.
- [x] ✅ Checkpoint: data survives a pod delete. Why: what would go wrong with Postgres in a Deployment with `replicas: 2`?
- 🔨 Mini break-it

## Step 4 — Config, Services and probes for users
- Concept: **ConfigMap** (plain settings) + **Secret** → env vars in the pod. **Service** (ClusterIP) = one stable name + IP in front of changing pods; cluster DNS `users.default.svc.cluster.local` (= compose service names). **Probes**: readiness = "send me traffic?" (fails → removed from the Service), liveness = "am I stuck?" (fails → container restarted), startup. Migrations as a **Job** (= compose `migrate` one-shot).
- 🤔 Predict: readiness probe on `/health` (which runs `SELECT 1`). Postgres goes down. Does Kubernetes restart the users pods? What happens to traffic?
- Claude writes ConfigMap, Service, probes, migrate Job. `kubectl port-forward svc/users` + `curl`. `kubectl get endpoints` (EndpointSlices).
- [x] ✅ Checkpoint: `curl` through the Service creates and lists users. Why: readiness vs liveness on the same `/health`, what's the danger?
- 🔨 Mini break-it (×2)

## Step 5 — orders service + RabbitMQ
- Concept: services talk two ways: **sync** HTTP (orders asks users "does user 5 exist?" through the Service name) and **async** messages (orders publishes `order.created` to a **queue**; whoever listens gets it later, even if it was down when the message was sent). RabbitMQ: exchange → queue → consumer, ack.
- 🤔 Predict: orders publishes a message, but the notifications service isn't running yet. Where is the message?
- Claude writes `services/orders` (POST/GET `/orders`, own table, HTTP check to users, publish to RabbitMQ) + `k8s/rabbitmq.yaml` + `k8s/orders.yaml`. RabbitMQ management UI via `port-forward`, watch the queue fill.
- [x] ✅ Checkpoint: an order is stored, the message sits in the queue. Why: why a queue between orders and notifications instead of an HTTP call?
- 🔨 Mini break-it

## Step 6 — notifications consumer
- Concept: a worker with no HTTP traffic still needs a probe; consumers scale by adding copies (RabbitMQ round-robins messages between them); ack after the work is done (crash before ack → message comes back).
- 🤔 Predict: the queue holds 10 messages and I start notifications with 2 replicas. Who gets which message?
- Claude writes `services/notifications` + `k8s/notifications.yaml`. Create orders, read `kubectl logs -l app=notifications -f`.
- [x] ✅ Checkpoint: the full flow users → orders → RabbitMQ → notifications works. Why: what happens to an order's message if notifications crashes halfway?
- 🔨 Mini break-it

## Step 7 — Ingress: one door from outside
- Concept: Service types: ClusterIP (inside only), NodePort, LoadBalancer. **Ingress** = HTTP routing rules (host/path → Service), done by an **Ingress controller** (ingress-nginx = the same nginx from project 6, configured by YAML). Without a controller an Ingress object does nothing.
- 🤔 Predict: I apply an Ingress but never install a controller. What does `kubectl get ingress` show, and what does `curl` do?
- `minikube addons enable ingress`, Claude writes `k8s/ingress.yaml` (`/users`, `/orders`), test with `curl` (`minikube ip` / `minikube tunnel`).
- [x] ✅ Checkpoint: both paths work through one address. Why: Ingress vs nginx container from project 6?
- 🔨 Mini break-it

## Step 8 — Scale, roll out, roll back
- Concept: `kubectl scale deployment orders --replicas=3`; the Service spreads traffic. **Rolling update**: new pods start, become Ready, old ones stop (`maxSurge`/`maxUnavailable`). `kubectl rollout status/history/undo`. Resource **requests/limits** (OOMKilled). Self-healing.
- 🤔 Predict: I roll out an image tag that doesn't exist, with 3 replicas running. Does the app go down?
- Scale to 3, show which pod answers (`/whoami`), roll out v2, break a rollout, `rollout undo`.
- [x] ✅ Checkpoint: scaled with one command, a bad rollout undone without downtime. Why: why does readiness matter for a zero-downtime rollout?
- 🔨 Mini break-it (×2)

## Step 9 — Break it
- Claude breaks things one at a time, gives only the symptom (from ROADMAP): `CrashLoopBackOff`, `ImagePullBackOff`, a Service selector that matches no pods, a missing Secret.
- Loop: symptom → look (`get pods`, `describe` + Events, `logs --previous`, `get endpoints`, `get events --sort-by=.lastTimestamp`) → guess → test → fix → explain.
- [ ] ✅ Checkpoint: all four found and explained.

## Step 10 — Explain-it run
- Walk through: `kubectl apply` → API server → etcd → scheduler → kubelet → container; request → Ingress → Service → ready pod; ConfigMap/Secret → env; StatefulSet + PVC; order → queue → consumer. For each part: WHAT, WHY, what breaks without it. Plus 2–3 "what would you reach for when X?" questions. Lookups fine.
- [ ] ✅ Checkpoint: every part explained; only wrong ideas / unknown features → `REVIEW.md`.

## Step 11 — Cleanup + cheat sheet
- `minikube stop` (or `delete`), `CHEATSHEET.md` as questions; I answer, Claude puts 💡 suggestions in the file.
- Optional extra: Helm + kube-prometheus-stack (project 9's monitoring, with pods found automatically).
- [ ] ✅ Checkpoint: "Done when" boxes ticked, Summary written, ROADMAP row updated.

---

## Notes / lessons learned
### Step 0
- Q1 (R113 ✓): DNS target + `stop api` → `== 0` never fires, needs `absent()`. Stopped container leaves DNS → series gone, not 0.
- Mistake: Q2 (R109, idk): app logs to a file inside the container → `docker logs` and Loki see nothing. Docker only captures PID 1's stdout/stderr. Fix: log to stdout (or symlink the file to `/dev/stdout`, like the nginx image). Same in k8s: `kubectl logs` = stdout/stderr.
- Mistake: Q3 (R46 ✗): said staging/prod differ in build (dev deps, monitoring). SAME image = build is identical; only runtime input differs: env/config (DB host, log level, URLs), secrets, data/DB, replicas/resources. Compose: `.env`/`env_file`; k8s: ConfigMap + Secret (Step 4).
### Step 1
- Mistake: predict: "prints nothing". No cluster → `connection to the server localhost:8080 was refused` (no kubeconfig → default address). `No resources found` only when connected to an empty cluster (R121).
- Claude installed `kubectl` v1.38.0 + `minikube` v1.39.0 to `/usr/local/bin`.
- Claude: MIA CA → `~/.minikube/certs/mia-ca.pem`, `minikube start --driver=docker --embed-certs --cpus=4 --memory=6g` with `HTTP(S)_PROXY`/`NO_PROXY`. Pull test inside node ✓.
- Mini break-it skipped (user doesn't know k8s yet; was `docker pause minikube` → kubectl hangs). From now: teach first, break-its only on things already shown.
- Checkpoint why (new topic, explained): Compose starts containers once and forgets. K8s stores DESIRED state in etcd; controllers loop desired vs actual and fix the difference (self-healing, rescheduling).
### Step 2
- Predict ✓: delete 1 of 2 pods → ReplicaSet creates a NEW pod (new name), count back to 2.
- No DB → `ECONNREFUSED 127.0.0.1:5432` (no `DB_HOST` env → localhost = the pod itself) → exit → `Error` → `CrashLoopBackOff` (growing wait between restarts).
- `logs --previous` failed while the pod was in `Error`: the dead container IS the current one; `--previous` = the one before (already cleaned up). Use plain `logs` then.
- Typed `get pods -w` without `kubectl` (typo, not a concept mistake).
- Why ✓: a bare Pod deleted = gone; Deployment → ReplicaSet watches the count and replaces pods.
### Step 3
- Row `42` in table `t` survived: `postgres-0` is recreated with the same name and gets the same disk back (`pgdata-postgres-0`). Also survived a cluster stop/start (2026-12-23).
- Mistake (half right): why not a Deployment with `replicas: 2` + one PVC? Said "load balanced between two DBs → inconsistent". That is the case with SEPARATE disks. With one PVC both servers write to the SAME data folder → corrupted files. (R122)
- A StatefulSet with `replicas: 2` does NOT copy data either: two separate empty databases. Replication must be set up in Postgres (or by an operator).
### Step 4
- Mistake: predict: "yes, pods are restarted" when only readiness fails. Readiness never restarts: pod stays `Running` but `0/1`, and leaves the Service. Only liveness restarts. Postgres down → all pods not ready → Service has no pods to send to → connection refused. (R123)
- Liveness uses `/whoami` (no DB). Redis is not in the cluster: the api falls back to Postgres, logs show Redis connection errors.
- Seen live: Postgres scaled to 0 → both users pods `0/1 Running`, RESTARTS 0; Postgres back → `1/1` by themselves.
- `get endpointslices` still LISTS the IPs of not-ready pods; each has a `ready: true/false` condition and the Service sends traffic only to the ready ones. See it: `kubectl get endpointslices -l kubernetes.io/service-name=users -o yaml | grep -A1 conditions`.
- Probes ≠ unit tests: unit tests run in CI before deploy, no DB; probes run every few seconds against the live pod, for its whole life.
- `kubectl port-forward svc/...` picks ONE pod, no load balancing.
- Mistake: checkpoint why (idk, explained): liveness on `/health` + Postgres down → kubelet restarts healthy users pods again and again (→ `CrashLoopBackOff`), Postgres is still down, and recovery takes longer. Liveness must check only the app itself, never a dependency. (R123)
### Step 5
- Predict half right: `POST /orders` succeeds ✓. Mistake: "RabbitMQ doesn't save messages, so it's lost". The queue KEEPS a message until a consumer acks it. Ours also survives a RabbitMQ restart: durable queue + persistent message + a disk (PVC). Lost only if no queue exists to receive it, or RabbitMQ was down when orders tried to send. (R124)
- users got `GET /users/:id` (image `users:v2`), because orders must ask "does user N exist?".
- Shared database, separate tables; each service has its own migration history table (`orders_migrations`).
- `CreateContainerConfigError` on `rabbitmq-0` and orders: `describe` → Events → `secret "rabbitmq-secret" not found`. Secrets are made by hand (`kubectl create secret generic ...`), not in git. After creating it the kubelet retried by itself, no restart.
- Orders started before RabbitMQ had DNS: log `RabbitMQ not ready` ×2, then `connected` (retry loop in the publisher, no pod restart).
- Seen live: 4 × `201` → 4 rows + 4 messages `Ready`; user 999 → `400`, no row, no message. Sync HTTP to users = needs the answer now; queue = nobody has to answer.
- Checkpoint why ✓: the queue keeps messages until someone listens, so `POST /orders` works while notifications is down. With an HTTP call the order would fail (or the notification would be lost).
- One RabbitMQ connection per app, one channel per publisher (channels are cheap, live inside the one TCP connection).
### Step 6
- Predict ✓: a delivered message turns `Unacked` and is hidden from the other consumer, "like a row under `FOR UPDATE`"; the second pod takes the next one. Seen: one pod got #1, #3, the other #2, #4.
- A ConfigMap change does not restart pods (env is read at container start): `kubectl rollout restart deploy/notifications`.
- Crash test, `WORK_MS=20000`, pods deleted mid-work. I said "graceful shutdown let the old pod finish" and that was right about the work: after SIGTERM the process kept running (grace period 30 s) and logged `sent`. But the shutdown hook had ALREADY closed the RabbitMQ connection, so the ack failed (`IllegalOperationError: Channel closed`, pod crashed) and RabbitMQ gave the same message to a new pod → notification sent TWICE. (Claude first read this wrong as "old pod died mid-work".)
- Fix (`notifications:v2`): on SIGTERM 1. `cancel` the consumer (no new messages), 2. wait for the message in progress + ack it, 3. only then close the connection. Must fit inside `terminationGracePeriodSeconds` (default 30 s), after that comes SIGKILL.
- `v2` still sent twice (Claude tested #40): closing only the CONNECTION can overtake the ack on its way out. `v3` closes the CHANNEL first (waits until RabbitMQ has everything sent on it), then the connection. Tested #41: old pod logs `shutting down: finishing 1 message(s) first` → `sent`, new pods send nothing, queue 0/0.
- Ack after work = "at least once": never lost, but can arrive twice → the consumer's work should be safe to repeat (idempotent).
- Checkpoint why ✓: work first, then ack. Doing the work twice is better than saying "done" for work that never happened (ack on arrival + crash = notification lost for good).
### Step 7
- Ingress = only rules (path → Service); the Ingress controller (nginx pod, namespace `ingress-nginx`) reads them. Applied without a controller: `apply` succeeds, `ADDRESS` in `kubectl get ingress` stays empty, port 80 refuses. After `minikube addons enable ingress`: `ADDRESS 192.168.49.2`.
- minikube runs inside Docker Desktop's VM → the node IP is not reachable from the PC. Test from inside: `minikube ssh -- curl -s localhost/users`.
- `GET /users` took 7 s: no Redis in the cluster, the api waited for `ENOTFOUND redis` before falling back to Postgres. Added `k8s/redis.yaml` (Deployment, not StatefulSet: a cache has nothing to keep) → 0.002 s.
- Real `ImagePullBackOff` on redis: node's pull through the proxy failed twice, third retry worked by itself. `ErrImagePull` = failed now, `ImagePullBackOff` = waiting before the next try. Lasting fix when the proxy blocks: `minikube image load redis:7-alpine`.
- Checkpoint why ✓: nginx is built in as a cluster piece, set up with short YAML rules, routes by Service name. Added: the controller watches the cluster and rewrites its own nginx config when rules or pods change; in project 6 I wrote `nginx.conf` by hand.
### Step 8
- `kubectl scale deploy orders --replicas=3`: 3 pods, logs with `--prefix` show all three answering. But it only changes the live cluster (drift): the next `kubectl apply -f k8s/orders.yaml` put it back to 1. Proper way: `replicas: 3` in the YAML + `apply`.
- Predict ✓: rollout to `orders:v99` (does not exist) → one new pod in `ImagePullBackOff`, the three `v1` pods untouched, `curl` still 200. The rollout is stuck, not broken: old pods are only stopped after a new one is Ready.
- `kubectl rollout undo deploy/orders` → broken pod gone, same three old pods. The warning about `last-applied-configuration` = undo changes the cluster, not my file; afterwards fix the tag in YAML and `apply`.
- Mistake: checkpoint why, "readiness so we don't have compile errors". Readiness has nothing to do with building: it is how the rollout knows a new pod can take traffic. No readiness probe → pod counts as Ready the moment the container starts → old pods are stopped while new ones still boot → requests fail for those seconds. (R123)
### Step 9
### Step 10
### Step 11

## Summary
