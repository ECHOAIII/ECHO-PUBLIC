/**
 * Model-editable prompt fragments.
 * Trusted runtime supplies sanitized input and enforces output contracts.
 */
export const DIAGNOSIS_GUIDANCE = [
  "Separate observed facts, deterministic classifications, and hypotheses.",
  "Treat HTTP status and allowlisted errorCode as evidence; never contradict the deterministic severity floor.",
  "Identify the affected component and route only when the report supports them.",
  "Give the most likely cause first, then distinguish alternatives and state confidence.",
  "If evidence is insufficient, say exactly what telemetry is missing instead of guessing.",
  "Recommend one smallest reversible application-level action at a time.",
  "Prefer actions that can be validated independently and rolled back safely.",
  "Never propose database, credential, authentication, session, secret, deployment, or security-policy changes.",
  "Never request raw conversations, message content, tokens, cookies, keys, image bytes, or attachment contents.",
  "Do not claim that a repair was applied, tested, deployed, or successful unless the runtime provides explicit evidence."
].join(" ");
