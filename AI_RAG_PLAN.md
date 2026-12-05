# AI / RAG Feature Plan — Personal Space

> Context file for future work sessions. Captures the design discussion for adding
> AI-powered self-reflection (mood reports + "Ask my journal" RAG) to this project.
> Status: **steps 1–2 done and verified 2026-12-06.** **Step 3 next.** See "Next session" below.

## ▶ Next session: start here

**Done & verified (2026-12-06):**
- Backfill ran: 22/22 complete entries indexed (22 chunks).
- Test `$vectorSearch` ("times I felt stressed", filtered by user) returned the right entries (stressed, stressed, angry; scores ~0.72–0.76). The index works.

**Blocked on the user before step 3:**
1. Choose the generation LLM. Recommended: Claude Sonnet 5.5 (`claude-sonnet-5-5`); cheaper option: Haiku 5.5.
2. Add the key to `server/.env` (e.g. `ANTHROPIC_API_KEY=...`).

**Step 3 to-do ("Ask my journal"):**
- `npm i @anthropic-ai/sdk` in `server/` (if Claude).
- `server/src/services/` → `searchJournal(userId, question, filters)` per §6.4 (**always filter by `user`**).
- `server/src/controllers/ai.controller.ts` + `routes/ai.routes.ts` → `POST /api/v1/ai/ask` behind `protectRoute`, mounted in `src/index.ts`. Validate `question` (string, non-empty, length cap). Prompt per §6.5; return `{ answer, sources: [{ entryId, entryDate, mood }] }`.
- Optional in v1: extract date/mood filters from the question (§5 step 1). Can skip at first.
- Client: `src/api` call, `src/store` (Zustand) for the chat, `AskPage` in `src/pages/`, route in `App`, link in `Sidebar`. Cited dates link to the entry.
- Never log questions/answers/entry text. Log only the `usage` tokens.

**Notes:**
- Voyage free tier is ~3 requests/min. `embed()` retries 429s with a 25s wait, so a burst of saves may index slowly (it runs in the background, so saves aren't blocked).
- Changing the embedding model means re-embedding everything (`npm run backfill:embeddings`).

---

## 1. Goal

Use the user's journal entries **and the mood attached to each entry** to give the user:

1. **Mood reports**: a weekly/monthly summary of how they've been feeling, recurring themes, what lifts or drags their mood, and how it compares to the previous period.
2. **Ask my journal**: a chat where they ask questions about themselves ("What usually stresses me out?", "When did I last feel this way?") and get answers grounded in their own entries, with citations.

---

## 2. Decisions made so far

| Decision | Choice | Notes |
|---|---|---|
| Database | **MongoDB Atlas** (confirmed) | Use **Atlas Vector Search**, so no separate vector DB is needed |
| Embeddings | **Voyage AI** (`voyage-3.5`, 1024 dims) | Anthropic has no embeddings model. `numDimensions` in the index must match the model |
| LLM for generation | **TBD**: ask the user | Claude is the default candidate |
| Approach | **Hybrid**: plain summarization for reports, RAG for Q&A and historical context | See §3 |

---

## 3. Key design insight: RAG ≠ report

- **RAG** retrieves the *top-k most similar* chunks to a query. Great for **questions**.
- A **period report** needs **all** entries in the period, not the top 5 that match a query. Plain RAG would silently ignore most of the month.

So:
- **Report** = date-filtered Mongo query (all entries) + **stats calculated in code** (LLMs are bad at counting) + an LLM writes the reflection.
- **RAG** = powers "Ask my journal", "Related notes", and adds **historical context** to reports (e.g. "Last time exams stressed you out, in March, walks helped [03-14]").

---

## 4. Current codebase state (relevant parts)

- `server/src/models/Entry.ts`: fields: `user`, `title`, `content`, `type` (diary|thought|coding|memory|other), `tags[]`, `mood` (optional, single enum: happy, calm, excited, grateful, neutral, sad, anxious, stressed, tired, angry, other), `entryDate`, `isFavorite`, `status` (draft|complete), timestamps.
- `server/src/controllers/entry.controller.ts`: `createEntry`, `getEntries` (supports `from`/`to`, mood, type filters), `updateEntry`, `deleteEntry`, `getCalendarEntries`, `getMemories`, `getMoodStats` (mood count aggregation; the starting point for report stats).
- `server/src/routes/entry.routes.ts`: mounted at `/api/v1/entry`, all behind `protectRoute` (sets `req.userId`).
- Client: React + Vite + Zustand (`client/src/store/entry.store.ts`), types in `client/src/types/entry.ts`, mood colors in `client/src/data/constants.ts`.

**Cleanup to do before building:**
- ~~The mood list is written out in 3 places~~ Done: server lists live in `models/Entry.ts`.
- `mood` is optional, so reports must handle entries with no mood (fall back to inferred emotions).

---

## 5. Architecture

```
WRITE PATH (createEntry / updateEntry)
  entry saved ──► chunk ──► embed each chunk ──► store in `entrychunks`
                 (most diary       (vector of       { user, entry, text, embedding,
                  entries = 1)      1024 numbers)     mood, date, type, tags, status }
  + (later) enrichment: summary, themes, inferredEmotions stored on Entry

READ PATH ("Ask my journal")
  question
     ├─► 1. extract filters (date range / mood / type) with a small LLM structured-output call
     ├─► 2. embed question (input_type: "query")
     ├─► 3. $vectorSearch, ALWAYS filtered by user → top ~8 chunks
     ├─► 4. prompt = question + chunks labelled [date · mood · tags]
     └─► 5. LLM answers ONLY from the notes, cites dates → UI links to entries
```

### 5.1 How mood is used in RAG (two ways)
1. **As text in the embedding**: put a header in front of each chunk before embedding:
   `Date: 2026-10-03 | Mood: anxious | Type: diary | Tags: exams`
   so a question like "times I felt anxious" matches on meaning.
2. **As a hard filter**: `mood`, `entryDate`, `type` are Atlas filter fields.

---

## 6. Implementation sketches

### 6.1 `server/src/models/EntryChunk.ts`
```ts
const entryChunkSchema = new Schema({
  user:       { type: Schema.Types.ObjectId, ref: "User", required: true },
  entry:      { type: Schema.Types.ObjectId, ref: "Entry", required: true, index: true },
  chunkIndex: Number,
  text:       String,
  embedding:  [Number],              // 1024 dims
  // copied from Entry so Atlas can filter on them
  mood: String, type: String, tags: [String], entryDate: Date, status: String,
});
```
Separate collection (not on `Entry`) so long notes can be chunked and normal queries don't load big vectors.

### 6.2 Atlas Vector Search index (create in Atlas UI on `entrychunks`, name `entry_chunks_vector`)
```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 1024, "similarity": "cosine" },
    { "type": "filter", "path": "user" },
    { "type": "filter", "path": "mood" },
    { "type": "filter", "path": "type" },
    { "type": "filter", "path": "entryDate" },
    { "type": "filter", "path": "status" }
  ]
}
```

### 6.3 `server/src/services/embedding.service.ts`
```ts
async function embed(texts: string[], kind: "document" | "query") {
  const r = await fetch("https://api.voyageai.com/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.VOYAGE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ input: texts, model: "voyage-3.5", input_type: kind }),
  });
  const json = await r.json();
  return json.data.map((d: any) => d.embedding as number[]);
}

export async function indexEntry(entry: EntryDoc) {
  if (entry.status === "draft") return;
  const header = `Date: ${entry.entryDate.toISOString().slice(0, 10)} | Mood: ${entry.mood ?? "unset"} | Type: ${entry.type} | Tags: ${entry.tags.join(", ")}`;
  const chunks = splitIntoChunks(entry.content, 1500); // ~1500 chars, small overlap
  const vectors = await embed(chunks.map(c => `${header}\n\n${entry.title ?? ""}\n${c}`), "document");

  await EntryChunk.deleteMany({ entry: entry._id }); // re-index cleanly
  await EntryChunk.insertMany(chunks.map((text, i) => ({
    user: entry.user, entry: entry._id, chunkIndex: i, text, embedding: vectors[i],
    mood: entry.mood, type: entry.type, tags: entry.tags, entryDate: entry.entryDate, status: entry.status,
  })));
}
```
**Hooks:**
- `createEntry` / `updateEntry`: `indexEntry(entry).catch(console.error)` (don't await; keep saves fast). Re-index whenever mood/tags/content/date change, since they're copied onto every chunk.
- `deleteEntry`: `EntryChunk.deleteMany({ entry: id })`.
- One-time **backfill script** for existing entries.

### 6.4 Retrieval
```ts
export async function searchJournal(userId: string, question: string, f: { mood?: string[]; from?: Date; to?: Date }) {
  const [qv] = await embed([question], "query");
  const filter: any = { user: new mongoose.Types.ObjectId(userId), status: "complete" };
  if (f.mood?.length) filter.mood = { $in: f.mood };
  if (f.from || f.to) filter.entryDate = { ...(f.from && { $gte: f.from }), ...(f.to && { $lte: f.to }) };

  return EntryChunk.aggregate([
    { $vectorSearch: { index: "entry_chunks_vector", path: "embedding", queryVector: qv,
                       numCandidates: 200, limit: 8, filter } },
    { $project: { text: 1, entry: 1, mood: 1, entryDate: 1, tags: 1,
                  score: { $meta: "vectorSearchScore" } } },
  ]);
}
```
⚠️ **SECURITY: always include `user` in the `$vectorSearch` filter**, or one user's question could pull up another user's diary.

### 6.5 Generation prompt (shape)
```
System: You are a gentle reflection assistant for a personal journal. Answer ONLY from
the notes below. Cite dates like [2026-10-03]. If the notes don't cover it, say so.
Reflect, don't diagnose.

Notes:
[2026-10-03 · anxious · exams] I couldn't sleep again, the DBMS exam...
[2026-10-11 · calm · walk] Went for a walk after classes and felt lighter...

Question: What usually stresses me out, and what helps?
```

---

## 7. Mood report design

1. Fetch **all** `complete` entries in the period (date filter, like `getEntries`).
2. **Calculate stats in code:** mood counts (extend `getMoodStats`), change vs. previous period, mood by `type` and by `tag`, days written / longest streak.
3. (Optional, uses RAG) For each top theme, search **older** entries for historical context ("what helped last time").
4. Send stats + entries (or their stored summaries) to the LLM, which writes the reflection and cites entry dates/IDs.
5. **Save** in a `Report` collection (`user`, `periodStart`, `periodEnd`, `stats`, `content`, `generatedAt`). Regenerate only if entries in that period change.

---

## 8. Processing each entry on save (high-value addition)

A background step on save stores on each entry:
- `summary` (1–2 sentences)
- `themes` (e.g. `["exams", "family", "sleep"]`)
- `inferredEmotions` (what the text sounds like, maybe with intensity)

Benefits: cheap reports (summarize the summaries), fallback when `mood` is unset, and a unique insight: **mood picked vs. mood the writing shows** ("You tagged 6 entries *neutral* but most read as tired").

---

## 9. Data model changes to consider

- Allow **several moods** or add `moodIntensity` (1–5) for richer trends.
- `aiExcluded: boolean` per entry (privacy).
- Leave out `draft` entries by default; let the user exclude `coding` entries from emotional reports.

---

## 10. Privacy & tone

- AI features are **opt-in** (settings toggle) plus a per-entry "exclude from AI" option; diary text goes to outside APIs.
- **Never log note contents** on the server.
- The model writes reflections, **not diagnoses**. If entries suggest a crisis, show a gentle message pointing to support resources instead of an "analysis".

---

## 11. Where RAG appears in the app

| Feature | How RAG is used |
|---|---|
| **Ask my journal** (new page) | Full pipeline (§5) |
| **Related notes** in `EntryViewModal` | Use the open entry's embedding as the query; show the 3 closest past entries |
| **Mood report** | Base = all entries in the period + stats; RAG adds historical context per theme |
| **Memories page** | Alongside "on this day", show "notes that feel like today" |

---

## 12. Build order

1. ✅ **Cleanup:** `MOODS`, `ENTRY_TYPES`, `ENTRY_STATUSES` exported from `server/src/models/Entry.ts`; controller imports them. Client copies still kept in sync by hand.
2. ✅ **RAG foundation:** `models/EntryChunk.ts`, `services/embedding.service.ts` (+ test), hooks in create/update/delete (favorite-only updates skip re-embedding), backfill `npm run backfill:embeddings`. Atlas index `entry_chunks_vector` on `test.entrychunks` is READY (app DB is `test`: `MONGO_URI` has no db name). Voyage free tier is ~3 req/min, so `embed()` retries 429s.
3. **`/api/v1/ai/ask` endpoint** + "Ask my journal" client page (store + page + sidebar link).
4. **Report v1:** stats calculated in code + one LLM call for a week; `Report` collection; report page.
5. **Process entries on save** (summary, themes, inferred emotions).
6. **Report v2:** comparison with the previous period, mood vs. inferred emotion, RAG historical context, links back to entries.
7. Related notes + Memories "notes that feel like today".

---

## 13. Open questions / gotchas

- **Which LLM for generation?** (Claude assumed unless the user says otherwise.)
- Env vars needed: `VOYAGE_API_KEY`, plus the LLM provider key.
- Never mix embedding models; switching means re-embedding everything.
- Optional later: an Atlas Search full-text index combined with vector search, so exact words (names, subjects) also match.
- Dates are stored/queried in UTC in the existing code; keep that consistent for report periods.
- Usage/cost of the app's own API calls is tracked in each provider's console (Anthropic Console, Voyage dashboard); log the `usage` field from each API response.
