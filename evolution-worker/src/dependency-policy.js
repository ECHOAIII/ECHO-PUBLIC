const MAX_DEPENDENCIES_PER_PROPOSAL = 5;
const MAX_PACKAGE_NAME_LENGTH = 214;

// Exact versions only: no tags, ranges, URLs, git dependencies, or local paths.
const EXACT_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\\/)?[a-z0-9][a-z0-9._-]*$/;

function validPackageName(name) {
  return typeof name === "string" &&
    name.length > 0 &&
    name.length <= MAX_PACKAGE_NAME_LENGTH &&
    PACKAGE_NAME.test(name) &&
    !name.includes("..");
}

/**
 * Apply a narrowly-scoped dependency proposal to a package manifest.
 * This function never runs npm and never changes scripts, package identity,
 * engines, overrides, workspaces, or any field other than dependencies.
 */
export function applyDependencyProposal(manifest, proposal) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("Invalid package manifest.");
  }
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal) ||
      Object.keys(proposal).sort().join(",") !== "packages") {
    throw new Error("Dependency proposal must contain only packages.");
  }
  if (!Array.isArray(proposal.packages) ||
      proposal.packages.length < 1 ||
      proposal.packages.length > MAX_DEPENDENCIES_PER_PROPOSAL) {
    throw new Error("Dependency proposal must contain between 1 and 5 packages.");
  }

  const next = structuredClone(manifest);
  for (const section of ["dependencies", "devDependencies"]) {
    if (next[section] !== undefined &&
        (!next[section] || typeof next[section] !== "object" || Array.isArray(next[section]))) {
      throw new Error("Dependency sections must be plain objects.");
    }
  }
  const seen = new Set();

  for (const item of proposal.packages) {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        Object.keys(item).sort().join(",") !== "name,type,version") {
      throw new Error("Each dependency must contain exactly name, type, and version.");
    }
    const { name, type, version } = item;
    if (!validPackageName(name)) throw new Error("Invalid npm package name.");
    if (type !== "dependencies" && type !== "devDependencies") {
      throw new Error("Only dependencies and devDependencies are allowed.");
    }
    if (typeof version !== "string" || !EXACT_VERSION.test(version)) {
      throw new Error("Dependencies must use an exact semantic version.");
    }
    if (seen.has(name)) throw new Error("Duplicate dependency in proposal.");
    seen.add(name);

    const otherType = type === "dependencies" ? "devDependencies" : "dependencies";
    if (next[otherType]?.[name] !== undefined) {
      throw new Error("Dependency already exists in the other dependency section.");
    }
    const current = next[type] && next[type][name];
    if (current && current !== version) {
      throw new Error("Existing dependency version conflict.");
    }
    if (!next[type]) next[type] = {};
    next[type][name] = version;
  }

  return next;
}
