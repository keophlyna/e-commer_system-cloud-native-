# 🛒 E-Commerce System — Cloud Native

A backend for an online store, built as a university midterm project. It's designed to work the way real production systems do — broken into small independent services, each doing one job, all deployed to the cloud.

If you've ever used an app to browse products, place an order, and pay for it, this project handles exactly that — just without a frontend.

---

## 🎯 What It Does

There are four core parts of the system:

- **Auth** — sign up, log in, get a session token
- **Products** — vendors list items for sale; anyone can browse them
- **Orders** — customers place orders; stock is checked and reserved automatically
- **Payments** — customers pay for their orders; the system tracks every status change

All four parts run independently and talk to each other only when they need to. A central **API Gateway** sits in front of everything, checking that every request is from a logged-in user before letting it through.

---

## 🧰 Tech Stack

| What | How |
|---|---|
| Language & framework | Node.js + Express |
| Database | MongoDB Atlas |
| Containers | Docker + Docker Compose |
| Load balancer | NGINX |
| Cloud | AWS EC2 (3 servers) |
| Auth | JWT tokens + bcrypt password hashing |

---

## 🏗️ How It's Structured

Think of it like a restaurant:

- **NGINX** is the front door — it receives every request and sends it to the right part of the kitchen.
- **API Gateway** is the host — it checks your reservation (JWT token) before you get seated.
- **Auth, Product, Order, Payment** are the kitchen stations — each one only handles its own area.
- **MongoDB** is the shared pantry — all stations pull from and write to the same database.

```
You (or an app)
       ↓
   NGINX  ← one entry point, routes traffic by URL
       ↓
 API Gateway  ← checks your login token
       ↓
  The right service  ← Auth / Product / Order / Payment
       ↓
  MongoDB Atlas  ← saves everything
```

Each service runs as **two copies** on the cloud, so if one crashes, the other keeps going without interruption.

**Deployment across 3 AWS EC2 servers:**

- **Server 1** — NGINX load balancer + API Gateway
- **Server 2** — Auth service + Product service
- **Server 3** — Order service + Payment service

---

## ✨ Key Features

- **Login protection** — all endpoints (except register and login) require a valid token. The gateway checks it once so individual services don't have to.
- **Two user roles** — `customer` (can browse, order, pay) and `vendor` (can list and manage products).
- **Automatic stock management** — when you place an order, stock is reserved. When you cancel, it's restored.
- **Safe internal calls** — when the Order service needs to talk to the Product service internally, those calls are cryptographically signed so nothing external can fake them.
- **No duplicate orders** — every order and payment requires a unique key from the client, preventing accidental double-submissions.
- **Rate limiting** — the gateway blocks IPs that send too many requests too fast (100 per 15 minutes).

---

## 🚀 Getting Started

### What you need

- [Docker](https://www.docker.com/) installed
- A [MongoDB Atlas](https://www.mongodb.com/atlas) account (free tier works)

### Run it locally

**1. Clone the repo**

```bash
git clone https://github.com/keophlyna/e-commer_system-cloud-native-.git
cd e-commer_system-cloud-native-
```

**2. Set up environment variables**

Each service folder has a `.env.example` file. Copy each one to `.env` and fill in your values:

```bash
cp api-gateway/.env.example     api-gateway/.env
cp auth-service/.env.example    auth-service/.env
cp product-service/.env.example product-service/.env
cp order-service/.env.example   order-service/.env
cp payment-service/.env.example payment-service/.env
```

The three values that must match across all services:

```env
MONGODB_URI=<your MongoDB Atlas connection string>
JWT_SECRET=<any strong random string — must be identical everywhere>
INTERNAL_SERVICE_SECRET=<another strong random string for internal calls>
```

**3. Start everything**

```bash
docker compose -f docker-compose-ec2-2.yml up -d   # Auth + Product
docker compose -f docker-compose-ec2-3.yml up -d   # Order + Payment
docker compose -f docker-compose-ec2-4.yml up -d   # API Gateway
```

**4. Check it's working**

```bash
curl http://localhost:4000/health
```

You should see a JSON response showing all four services as reachable.

### Try the API

```bash
# Create an account
curl -X POST http://localhost:4000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Alice","email":"alice@example.com","password":"secret123","role":"customer"}'

# Log in (save the token from the response)
curl -X POST http://localhost:4000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"secret123"}'

# Browse products — no login needed
curl http://localhost:4000/products/view

# Place an order — requires the token from login
curl -X POST http://localhost:4000/orders/add \
  -H "Authorization: Bearer <your-token>" \
  -H "Content-Type: application/json" \
  -d '{"idempotencyKey":"order-001","items":[{"productId":"<product-id>","quantity":2}]}'
```

---

## 📝 License

Built as an academic midterm project. Free to reference or adapt for learning.
