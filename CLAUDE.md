# CLAUDE.md

Inkling (repo: `personal-space`) is a private journaling app: diary entries with mood, type, tags, favorites, calendar, "on this day" memories, and mood stats.

## Active work: AI / RAG feature

**Before working on anything AI-related (mood reports, "Ask my journal", embeddings, vector search), read [`AI_RAG_PLAN.md`](./AI_RAG_PLAN.md).** It records the agreed design, decisions made (MongoDB Atlas Vector Search, Voyage embeddings), code sketches, and the build order. Update that file as steps are completed or decisions change. Its status line and build order should reflect reality.

## Stack

- **client/**: React 19 + TypeScript + Vite, React Router, Zustand stores (`src/store/`), Axios instances (`src/api/`), plain CSS (`src/styles/global.css`).
- **server/**: Node + Express 5 + TypeScript (ESM, so imports use `.js` extensions), Mongoose 9 on **MongoDB Atlas**, JWT in an HTTP-only `token` cookie.

## Commands

| Where | Command | Purpose |
|---|---|---|
| `server/` | `npm run dev` | API with `tsx watch` on port 3000 |
| `server/` | `npm run build` | `tsc` → `dist/` |
| `client/` | `npm run dev` | Vite dev server (5173) |
| `client/` | `npm run build` / `npm run lint` | Type-check + build / ESLint |
| root | `npm run build` / `npm start` | Production: server also serves `client/dist` |

Server env: `MONGO_URI`, `JWT_SECRET`, `PORT`, `CLIENT_URL`, `NODE_ENV`. The planned AI work adds `VOYAGE_API_KEY` plus an LLM provider key.

## Conventions

- API base: `/api/v1/users` and `/api/v1/entry` (routes in `server/src/routes/`, all entry routes behind `protectRoute`, which sets `req.userId`).
- **Every entry query must be scoped by `user: req.userId`.** This includes Atlas `$vectorSearch` filters. This is a private diary.
- Controllers validate input by hand and return `{ message }` with the right status code; follow the existing style in `entry.controller.ts`.
- Dates: `entryDate` is handled in UTC; date query params are `YYYY-MM-DD`, months are `YYYY-MM`.
- Client dev uses `http://localhost:3000/api/v1/...`; production uses relative `/api/v1/...`.
- Mood/type/status lists: server source of truth is `MOODS` / `ENTRY_TYPES` / `ENTRY_STATUSES` in `server/src/models/Entry.ts`. The client keeps its own copies in `client/src/types/entry.ts` + `client/src/data/constants.ts`; keep them in sync by hand.
- Never log journal entry contents.
