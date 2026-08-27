# Campus Voice

Campus Voice is a full-stack college complaint management system based on [spec.md](spec.md). It gives students a clear reporting and tracking workflow, gives department staff a focused queue, and gives super admins an operational analytics view.

## Problem Statement

College complaints are often reported through paper forms, informal messages, and disconnected queues. Campus Voice gives students a traceable way to report campus issues and gives departments a shared workflow for triage, updates, escalation, and resolution.

## Features

- Responsive student, department staff, and super admin workspaces
- JWT login, role-based access control, bcrypt password hashing, and logout
- Student complaint submission with optional image/PDF attachment metadata
- Automatic offline category, priority, and summary suggestion
- Complaint search, status lifecycle, timeline, comments, and notifications
- Authenticated Socket.IO updates scoped to complaint participants
- MongoDB persistence with seeded demo records for an empty database
- SLA escalation worker for unresolved complaints
- Admin department workload analytics

## Technology Stack

- Frontend: React 19, Vite, Axios, Socket.IO client, Lucide React, Recharts
- Backend: Node.js, Express, Mongoose, JWT, bcryptjs, Multer, Helmet, CORS, Morgan, Compression
- Database: MongoDB Atlas
- Deployment: Vercel for the static frontend, Render Docker service for the backend
- Optional future integrations from the specification: Redis/BullMQ, Gemini/OpenRouter, Cloudinary/S3, and transactional email

## Screenshots

Screenshots should be added here before submission. Recommended captures are the login screen, student dashboard, new complaint form, complaint timeline drawer, staff queue, and admin analytics view. Store them under `docs/screenshots/` and link them using Markdown image links.

## Live Demo

Not deployed yet. After deployment, add the Vercel URL here:

`https://your-campus-voice.vercel.app`

## Backend

Not deployed yet. After creating the Render service, add its API URL here:

`https://your-campus-voice-api.onrender.com`

The API uses MongoDB for users, complaints, comments, and notifications, with seeded demo records added only when the database is empty. The local AI-style classifier, Socket.IO events, and in-process SLA escalation worker work without additional services. Redis/BullMQ, a hosted AI provider, cloud file storage, and transactional email remain optional next integrations.

## Requirements

- Node.js 18 or newer
- npm 9 or newer
- A modern browser

MongoDB is required. Redis and third-party API keys are not required for the local MVP.

## Run locally

From the project root:

```powershell
npm install
npm --prefix server install
npm --prefix client install
Copy-Item server/.env.example server/.env
npm run dev
```

Open `http://localhost:4000` in a browser. During development, Vite serves the app on port `4000` and proxies API and Socket.IO traffic to the server on port `4001`.

On macOS/Linux, the environment-file command is:

```bash
cp server/.env.example server/.env
```

The root `npm run dev` command starts both processes with `concurrently`. If you prefer separate terminals:

```powershell
npm run dev:server
npm run dev:client
```

## Demo accounts

All demo accounts use the password `password123`.

| Role | Email | What to explore |
| --- | --- | --- |
| Student | `student@campus.local` | Submit reports, attach a file, view status timeline, add comments |
| Department staff | `staff@campus.local` | Review the Infrastructure queue and update complaint status |
| Super admin | `admin@campus.local` | View all complaints and department workload analytics |

Registration is also available through the API for student accounts.

## Production build

Build the client and serve it from the API:

```powershell
npm run build
npm start
```

Then open `http://localhost:4001`. The server serves `client/dist` after the build using the `PORT=4001` value in `server/.env`. To preview the client separately during frontend work, use `npm --prefix client run preview`.

## Deploy with Docker

The repository includes a multi-stage [Dockerfile](Dockerfile). It builds the React client and runs the API as one production service.

Build and run it locally:

```powershell
docker build -t campus-voice .
docker run --rm -p 4001:4001 --env-file server/.env campus-voice
```

Open `http://localhost:4001`. A deployment platform should run the same image and provide these environment variables in its secret/environment settings:

```env
PORT=4001
CLIENT_ORIGIN=https://your-production-domain.example
JWT_SECRET=use-a-long-random-production-secret
MONGODB_URI=mongodb+srv://...
```

Do not commit `server/.env` or put database credentials in frontend variables. The platform must allow the deployed server's outbound IP addresses in MongoDB Atlas **Network Access**, and the database user must have the required database permissions. The health check is `GET /api/health`; a healthy deployment returns HTTP 200 with `mode: "mongodb"`.

For Render, Railway, Fly.io, Azure App Service, or another Docker host, select this repository's `Dockerfile`, expose the platform's assigned `PORT` (the server reads it automatically), and configure the four variables above. In a platform that assigns a dynamic port, set `PORT` to the value supplied by the platform and map that port to the container.

## API overview

For local development, the browser uses `/api` through the Vite proxy. The direct API base URL is `http://localhost:4001/api`. In a deployed frontend, set `VITE_API_URL` to the deployed backend URL ending in `/api`.

- `GET /health` - health check
- `POST /auth/login` - issue a JWT
- `POST /auth/register` - create a student account
- `GET /auth/me` - return the current user and role
- `GET /complaints` - return the role-filtered queue
- `GET /complaints/:id` - return a complaint detail
- `POST /complaints` - create a complaint with an optional PNG, JPEG, or PDF attachment up to 5 MB
- `PATCH /complaints/:id/status` - staff/admin status transition
- `POST /complaints/:id/comments` - add a timeline comment
- `GET /notifications` and `PATCH /notifications/read` - notification inbox
- `GET /admin/analytics` - admin-only workload metrics

Protected requests use `Authorization: Bearer <token>`. API payloads are validated with `express-validator`; authentication and submission routes are rate limited.

## Deployment Guide

1. Create a GitHub repository and push the project. Confirm `server/.env` is ignored and is not tracked. Commit only [server/.env.example](server/.env.example).
2. In MongoDB Atlas, create a production database user, choose a database name, configure Network Access for the backend provider, and copy the driver URI into the Render secret `MONGODB_URI`.
3. Import the repository into Vercel. The included [vercel.json](vercel.json) builds `client/dist` and enables SPA fallback. Add `VITE_API_URL=https://your-render-service.onrender.com/api` in Vercel if the frontend is deployed separately from the backend.
4. Create the backend in Render from the included [render.yaml](render.yaml), or create a Docker web service using [Dockerfile](Dockerfile). Set `CLIENT_ORIGIN` to the exact Vercel URL, then deploy.
5. Verify `https://your-render-service.onrender.com/api/health` returns HTTP 200 and `mode: "mongodb"`. Verify login, complaint creation, a staff status update, and the admin analytics page from the live Vercel URL.

Required production variables are listed by name in [server/.env.example](server/.env.example). Never commit actual database credentials, JWT secrets, API keys, or `.env` files.

## Environment Variables

Backend variables belong in the deployment platform's secret settings or `server/.env` for local development:

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port supplied by the host; Render supplies this automatically |
| `CLIENT_ORIGIN` | Exact frontend origin allowed by CORS and Socket.IO |
| `JWT_SECRET` | Long random secret used to sign access tokens |
| `MONGODB_URI` | MongoDB Atlas driver connection string |
| `DNS_SERVERS` | Optional comma-separated DNS servers for restricted local networks |

The separately deployed Vercel frontend may use `VITE_API_URL`, set to the Render API URL ending in `/api`. Do not put `MONGODB_URI`, `JWT_SECRET`, or any other backend secret in a `VITE_*` variable because Vite exposes those values to the browser.

## Project structure

```text
client/
  src/main.jsx       React application, screens, state, API calls, and Socket.IO events
  src/styles.css     responsive operator-console styling
server/
  src/index.js       Express API, RBAC, MongoDB models, events, and escalation worker
spec.md              single source of truth for product requirements
```

## Local behavior and reset

MongoDB stores users, complaints, comments, and notifications across restarts. Uploaded files are validated and represented in the complaint record but are not persisted to disk; connect Cloudinary or S3 for permanent attachment storage.

The built-in classifier uses the complaint text to suggest a department and urgency. It is a deterministic offline fallback for the AI integration described in the spec. The SLA worker escalates unresolved records that have been untouched for 24 hours; it checks once per minute while the API is running.

## Troubleshooting

**Port 4000 or 4001 is already in use:** stop the old project terminals and run `npm run dev` again. Vite is configured with a strict port so it will not silently move onto the backend port. If you intentionally change ports, update `server/.env` and the proxy target in `client/vite.config.js` together.

**The browser shows a network error:** confirm that both `npm run dev:server` and `npm run dev:client` are running, then visit `http://localhost:4000/api/health` and check for `{ "ok": true }`.

**The admin page is empty:** sign in with the admin account. Analytics is intentionally restricted by RBAC.

## Validation commands

```powershell
npm run build
node --check server/src/index.js
```

The build currently emits a non-blocking Vite warning about the charting bundle being larger than 500 kB. It does not prevent the production build.

## Next implementation phases

The current MVP covers the core authentication, complaint workflow, MongoDB persistence, status timeline, comments, notifications, fallback AI classification, SLA escalation, real-time events, responsive UI, and admin workload chart. The next production hardening steps from the spec are to move escalation/email jobs to BullMQ and Redis, connect a real Gemini/OpenRouter adapter, persist attachments in Cloudinary or S3, add transactional email, and add end-to-end integration coverage.
