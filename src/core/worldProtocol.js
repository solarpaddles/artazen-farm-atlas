// Both ends must agree on when a quiet writer is stale. The solo interval
// leaves enough time to miss one checkpoint without triggering a takeover.
export const WORLD_PROTOCOL = 4;
export const SOLO_CHECKPOINT_MS = 5000;
export const SHARED_CHECKPOINT_MS = 650;
export const STALE_WRITER_MS = 12000;
