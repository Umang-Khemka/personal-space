
import mongoose, {
  Schema,
  Types,
  type InferSchemaType,
} from "mongoose";

// Single source of truth on the server. Client copies: client/src/types/entry.ts, client/src/data/constants.ts
export const ENTRY_TYPES = [
  "diary",
  "thought",
  "coding",
  "memory",
  "other",
] as const;

export const MOODS = [
  "happy",
  "calm",
  "excited",
  "grateful",
  "neutral",
  "sad",
  "anxious",
  "stressed",
  "tired",
  "angry",
  "other",
] as const;

export const ENTRY_STATUSES = ["draft", "complete"] as const;

const entrySchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    title: {
      type: String,
      trim: true,
      maxlength: 150,
    },

    content: {
      type: String,
      required: true,
      trim: true,
    },

    type: {
      type: String,
      enum: ENTRY_TYPES,
      default: "diary",
      required: true,
    },

    tags: {
      type: [String],
      default: [],
    },

    mood: {
      type: String,
      enum: MOODS,
    },

    entryDate: {
      type: Date,
      default: Date.now,
      required: true,
    },

    isFavorite: {
      type: Boolean,
      default: false,
    },

    status: {
      type: String,
      enum: ENTRY_STATUSES,
      default: "complete",
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

entrySchema.index({ user: 1, entryDate: -1 });
entrySchema.index({ user: 1, isFavorite: 1 });

export type EntryType = InferSchemaType<typeof entrySchema>;

const Entry = mongoose.model("Entry", entrySchema);

export default Entry;