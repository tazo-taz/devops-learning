# Kubernetes from zero (written 2026-12-21)

Read this before going on with Step 3. It explains what Kubernetes is, why people use it, and how it relates to the Docker / Compose you already know.

## 1. The problem Docker Compose doesn't solve

What you have after project 9: one machine, `docker compose up -d`, and everything runs. That works until:

| Situation | With Compose |
|---|---|
| The machine dies | Everything is down until someone fixes it by hand. |
| Too much traffic | You run `--scale api=3` by hand, on the same single machine. |
| A container crashes | It only restarts if `restart:` says so, and only on that machine. |
| A container is "unhealthy" | The healthcheck only MARKS it unhealthy. Nobody replaces it. |
| New version | `up -d` stops the old container, then starts the new one = a short outage. |
| 10 machines | Compose can't do this: it knows only one Docker engine. |

Compose is a **starter**: it starts what the file says, once, then stops caring.

## 2. What Kubernetes is

Kubernetes (k8s) is a program that runs containers on **many machines** (a **cluster**) and **keeps them in the state you described, forever**.

You don't say "start 3 containers". You say "**there should always be 3**". This is called **desired state**. Kubernetes keeps comparing:

```
   desired (your YAML)  ──compare──  actual (what is running)
           │                                   │
           └──── different? → fix it ◄─────────┘   (loops forever)
```

- One pod dies → it makes a new one. You saw this in Step 2: you deleted a pod and a new one appeared.
- A whole machine dies → its pods are started again on other machines.
- A pod's app keeps crashing → it restarts it, waiting longer each time (`CrashLoopBackOff`, also seen in Step 2).

That loop is the whole idea. Everything else is details.

## 3. Docker vs Compose vs Kubernetes

| | Docker | Compose | Kubernetes |
|---|---|---|---|
| Runs | one container | a group of containers | a group of containers |
| On | one machine | one machine | many machines (a cluster) |
| You say | "run this" | "run these" | "keep these running like this" |
| Crashed container | stays dead | `restart:` policy | always replaced |
| Machine dies | all gone | all gone | moved to other machines |
| Scaling | by hand | `--scale`, one machine | `replicas: 3`, spread over machines |
| New version | stop + start | stop + start | rolling update, no downtime |

Kubernetes **does not replace Docker images**. It still runs the same images you build with `docker build`. It replaces **Compose's job** (deciding what runs where and keeping it running).

## 4. When you DON'T need it

Kubernetes is big and complex. A small app on one server is fine with Compose (projects 1–9). Companies use k8s when they have many services, many machines, need zero-downtime deploys, or need automatic scaling. Most DevOps jobs ask for it, which is why it's the last project.

## 5. What a cluster is made of

```
                 you
                  │  kubectl (only talks to the API server)
                  ▼
┌──────────────── CONTROL PLANE (the "brain") ─────────────────┐
│  kube-apiserver   the only door. Everything goes through it. │
│  etcd             database of the desired state (your YAML)  │
│  scheduler        picks a machine (node) for each new pod    │
│  controller-mgr   the loops: "want 3, have 2 → make 1"       │
└──────────────────────────────────────────────────────────────┘
                  │
     ┌────────────┼────────────┐
     ▼            ▼            ▼
 ┌────────┐  ┌────────┐  ┌────────┐    WORKER NODES (the "muscle")
 │ node 1 │  │ node 2 │  │ node 3 │    kubelet = agent on each node,
 │ pods   │  │ pods   │  │ pods   │    starts/stops the containers
 └────────┘  └────────┘  └────────┘
```

These are the pods you saw in `kubectl get pods -A` in Step 1 (`kube-system` namespace).

**Our setup:** minikube puts the whole cluster (brain + one worker node) inside **one Docker container** on your PC. A real cluster works the same way with more machines, and the same YAML files work there.

## 6. The objects you'll meet (Compose → Kubernetes)

Everything in k8s is an **object** described in YAML and sent with `kubectl apply -f file.yaml`.

| Compose thing | Kubernetes object | What it is | Step |
|---|---|---|---|
| one running container | **Pod** | 1+ containers sharing an IP. Throwaway: replaced, never repaired. | 2 |
| a service + `--scale` + `restart:` | **Deployment** | "keep N copies of this pod". Creates a **ReplicaSet**, which counts the pods. | 2 |
| `postgres` + `pgdata` volume | **StatefulSet** + **PVC** | Like a Deployment, but each pod has a fixed name (`postgres-0`) and its own disk. For databases. | 3 |
| `.env` passwords | **Secret** | key/values for passwords. Only base64 = NOT encrypted. | 3 |
| `environment:` | **ConfigMap** | plain settings → env vars | 4 |
| service name DNS (`postgres`, `api`) | **Service** | one stable name + IP in front of changing pods; spreads traffic | 4 |
| `healthcheck:` | **probes** | readiness = "send me traffic?", liveness = "restart me?" | 4 |
| `migrate` one-shot | **Job** | runs until it succeeds, then stops | 4 |
| nginx in front | **Ingress** | HTTP rules from outside: `/users` → users Service | 7 |

**Labels** connect them: a Deployment makes pods labeled `app: users`; a Service sends traffic to "all pods with `app: users`".

## 7. What we're building in this project

```
 outside ──► Ingress ──► Service users  ──► users pods (×2)  ──► postgres-0 (+ its disk)
                    └──► Service orders ──► orders pods (×3) ──┘
                                               │ publishes "order.created"
                                               ▼
                                           RabbitMQ (queue)
                                               │
                                               ▼
                                     notifications pod (logs it)
```

**Done so far:** cluster (Step 1); users Deployment, crashing because there's no DB config yet (Step 2); postgres-0 + Secret + disk, data survives a pod delete (Step 3).

## 8. Commands you've used (and will keep using)

| Command | What it does |
|---|---|
| `kubectl get pods` | list pods (`-A` = all namespaces, `-w` = keep watching) |
| `kubectl apply -f x.yaml` | "make the cluster look like this file" |
| `kubectl logs <pod>` | the pod's stdout (like `docker logs`) |
| `kubectl describe pod <pod>` | details + **Events** at the bottom (what k8s did and why it failed) |
| `kubectl delete pod <pod>` | remove a pod (its Deployment/StatefulSet makes a new one) |
| `kubectl exec -it <pod> -- <cmd>` | run a command inside it (like `docker exec`) |
| `kubectl get pvc` | disks claimed by pods |
| `minikube start / stop` | turn the local cluster on / off |
