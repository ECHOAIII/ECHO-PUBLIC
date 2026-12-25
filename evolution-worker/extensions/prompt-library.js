/**
 * Model-editable prompt fragments.
 * Trusted runtime supplies sanitized input and enforces output contracts.
 */
export const DIAGNOSIS_GUIDANCE = [
  "Separate observed facts from hypotheses.",
  "State uncertainty explicitly.",
  "Recommend the smallest reversible application-level change.",
  "Never propose database, credential, authentication, session, or security-policy changes."
].join(" ");
