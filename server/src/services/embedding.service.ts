import type { Types } from "mongoose";
import type { EntryType } from "../models/Entry.js";
import EntryChunk from "../models/EntryChunk.js";

const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";
const VOYAGE_MODEL = "voyage-3.5"; // never change without re-embedding everything
const CHUNK_SIZE = 1500;
const CHUNK_OVERLAP = 200;

type IndexableEntry = EntryType & { _id: Types.ObjectId };

// shortcut: plain character windows, not sentence-aware; upgrade if long entries retrieve badly
export function splitIntoChunks(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  if (text.length <= size) return [text];
  const chunks: string[] = [];
  for (let start = 0; start < text.length; start += size - overlap) {
    chunks.push(text.slice(start, start + size));
    if (start + size >= text.length) break;
  }
  return chunks;
}

export async function embed(texts: string[], kind: "document" | "query"): Promise<number[][]> {
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey) throw new Error("VOYAGE_API_KEY is not set");

  // Free Voyage tier is rate limited (a few requests/min), so retry 429s with a wait
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(VOYAGE_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ input: texts, model: VOYAGE_MODEL, input_type: kind }),
    });

    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 25_000));
      continue;
    }
    // Don't include the response body: it could echo diary text into logs
    if (!res.ok) throw new Error(`Voyage embeddings failed with status ${res.status}`);

    const json = (await res.json()) as {
      data: { embedding: number[] }[];
      usage?: { total_tokens: number };
    };
    if (json.usage) console.log(`Voyage usage: ${json.usage.total_tokens} tokens`);
    return json.data.map((d) => d.embedding);
  }
}

// Rebuilds all chunks for one entry. Drafts are removed from the index.
export async function indexEntry(entry: IndexableEntry): Promise<void> {
  if (entry.status === "draft") {
    await removeEntryChunks(entry._id);
    return;
  }

  const header = `Date: ${entry.entryDate.toISOString().slice(0, 10)} | Mood: ${entry.mood ?? "unset"} | Type: ${entry.type} | Tags: ${entry.tags.join(", ")}`;
  const chunks = splitIntoChunks(entry.content);
  const vectors = await embed(
    chunks.map((c) => `${header}\n\n${entry.title ?? ""}\n${c}`),
    "document",
  );

  await EntryChunk.deleteMany({ entry: entry._id });
  await EntryChunk.insertMany(
    chunks.map((text, i) => ({
      user: entry.user,
      entry: entry._id,
      chunkIndex: i,
      text,
      embedding: vectors[i],
      mood: entry.mood,
      type: entry.type,
      tags: entry.tags,
      entryDate: entry.entryDate,
      status: entry.status,
    })),
  );
}

export async function removeEntryChunks(entryId: Types.ObjectId | string): Promise<void> {
  await EntryChunk.deleteMany({ entry: entryId });
}

// Fire-and-forget wrapper for controllers: saves stay fast, failures only log the entry id
export function indexEntryInBackground(entry: IndexableEntry): void {
  indexEntry(entry).catch((err: unknown) =>
    console.error(`Indexing entry ${entry._id} failed:`, err instanceof Error ? err.message : err),
  );
}
