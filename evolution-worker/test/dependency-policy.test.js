import test from "node:test";
import assert from "node:assert/strict";
import { applyDependencyProposal } from "../src/dependency-policy.js";

const manifest = {
  name: "echo-evolution",
  version: "0.2.0",
  private: true,
  type: "module",
  scripts: { test: "node --test" },
  devDependencies: { wrangler: "^4.0.0" }
};

test("adds a pinned production dependency without changing scripts", () => {
  const result = applyDependencyProposal(manifest, {
    packages: [{ name: "zod", type: "dependencies", version: "4.0.5" }]
  });
  assert.equal(result.dependencies.zod, "4.0.5");
  assert.deepEqual(result.scripts, manifest.scripts);
  assert.equal(result.devDependencies.wrangler, "^4.0.0");
  assert.equal(manifest.dependencies, undefined);
});

test("adds a pinned development dependency", () => {
  const result = applyDependencyProposal(manifest, {
    packages: [{ name: "vitest", type: "devDependencies", version: "3.2.4" }]
  });
  assert.equal(result.devDependencies.vitest, "3.2.4");
});

test("rejects package scripts and manifest-controlled fields", () => {
  assert.throws(() => applyDependencyProposal(manifest, {
    packages: [{ name: "zod", type: "dependencies", version: "^4.0.5", scripts: "evil" }]
  }), /exactly name, type, and version/);
  assert.throws(() => applyDependencyProposal(manifest, {
    packages: [{ name: "zod", type: "scripts", version: "4.0.5" }]
  }), /Only dependencies/);
  assert.throws(() => applyDependencyProposal(manifest, {
    packages: [{ name: "zod", type: "dependencies", version: "latest" }]
  }), /exact semantic version/);
});

test("rejects URL, git, local, and malformed package names", () => {
  for (const name of ["https://example.com/pkg.tgz", "git+https://example.com/a.git", "../evil", "file:../evil", "UpperCase"]) {
    assert.throws(() => applyDependencyProposal(manifest, {
      packages: [{ name, type: "dependencies", version: "1.2.3" }]
    }), /Invalid npm package name/);
  }
});

test("rejects duplicate packages, conflicting versions, and oversized proposals", () => {
  assert.throws(() => applyDependencyProposal(manifest, {
    packages: [
      { name: "zod", type: "dependencies", version: "4.0.5" },
      { name: "zod", type: "dependencies", version: "4.0.5" }
    ]
  }), /Duplicate dependency/);
  assert.throws(() => applyDependencyProposal(manifest, {
    packages: [{ name: "wrangler", type: "devDependencies", version: "5.0.0" }]
  }), /version conflict/);
  assert.throws(() => applyDependencyProposal(manifest, {
    packages: Array.from({ length: 6 }, (_, i) => ({
      name: "pkg" + i, type: "dependencies", version: "1.0.0"
    }))
  }), /between 1 and 5/);
});

test("rejects the same package appearing in both dependency sections", () => {
  const dual = {
    ...manifest,
    dependencies: { zod: "4.0.5" }
  };
  assert.throws(() => applyDependencyProposal(dual, {
    packages: [{ name: "zod", type: "devDependencies", version: "4.0.5" }]
  }), /other dependency section/);
});

test("rejects malformed dependency sections instead of coercing them", () => {
  const malformed = { ...manifest, dependencies: [] };
  assert.throws(() => applyDependencyProposal(malformed, {
    packages: [{ name: "zod", type: "dependencies", version: "4.0.5" }]
  }), /plain objects/);
});
