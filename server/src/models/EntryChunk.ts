import mongoose, { Schema } from "mongoose";

// One row per chunk of an entry, with its embedding. Searched via the Atlas
// Vector Search index `entry_chunks_vector` (see AI_RAG_PLAN.md §6.2).
const entryChunkSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true },
  entry: { type: Schema.Types.ObjectId, ref: "Entry", required: true, index: true },
  chunkIndex: { type: Number, required: true },
  text: { type: String, required: true },
  embedding: { type: [Number], required: true }, // 1024 dims (voyage-3.5)
  // Copied from Entry so Atlas can filter on them
  mood: String,
  type: String,
  tags: [String],
  entryDate: Date,
  status: String,
});

const EntryChunk = mongoose.model("EntryChunk", entryChunkSchema);

export default EntryChunk;
