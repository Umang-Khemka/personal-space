import { test } from "node:test";
import assert from "node:assert/strict";
import { splitIntoChunks } from "./embedding.service.js";

test("short text stays one chunk", () => {
  assert.deepEqual(splitIntoChunks("hello", 10, 2), ["hello"]);
});

test("long text is covered by overlapping chunks", () => {
  const text = "abcdefghijklmnopqrstuvwxyz";
  const chunks = splitIntoChunks(text, 10, 3);
  assert.deepEqual(chunks, ["abcdefghij", "hijklmnopq", "opqrstuvwx", "vwxyz"]);
  assert.ok(chunks.every((c) => c.length <= 10));
});

test("exact multiple does not produce an empty tail", () => {
  const chunks = splitIntoChunks("a".repeat(17), 10, 3);
  assert.deepEqual(chunks.map((c) => c.length), [10, 10]);
});
