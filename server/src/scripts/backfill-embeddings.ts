// One-time: embed every existing complete entry. Safe to re-run (each entry is re-indexed cleanly).
// Usage (from server/): npm run backfill:embeddings
import dotenv from "dotenv";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Entry from "../models/Entry.js";
import { indexEntry } from "../services/embedding.service.js";

dotenv.config();
await connectDB();

const entries = await Entry.find({ status: "complete" });
console.log(`Backfilling ${entries.length} entries...`);

let failed = 0;
for (const [i, entry] of entries.entries()) {
  try {
    await indexEntry(entry);
    console.log(`[${i + 1}/${entries.length}] indexed ${entry._id}`);
  } catch (err) {
    failed++;
    console.error(`[${i + 1}/${entries.length}] failed ${entry._id}:`, err instanceof Error ? err.message : err);
  }
}

console.log(`Done. ${entries.length - failed} indexed, ${failed} failed.`);
await mongoose.disconnect();
