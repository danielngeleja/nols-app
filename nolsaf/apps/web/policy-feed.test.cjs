const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), test = require("node:test"), ts = require("typescript");

// Loads the real policy text the way the website does, without a browser or a build.
for (const ext of [".ts", ".tsx"]) require.extensions[ext] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, file);
const Module = require("node:module"), resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...rest) { return resolve.call(this, name.startsWith("@/") ? path.join(__dirname, name.slice(2)) : name, ...rest); };
const feed = require("./lib/policyFeed.ts");

test("every summary point stands on a clause that still says it", () => assert.deepEqual(feed.policyProblems(), []));

test("a number the clause does not have is caught", () => {
  const { parts } = feed.policyWords("cancellation");
  assert.match(feed.pointProblem({ big: "All back", says: "Within 48 hours.", clause: "2.1" }, parts), /does not say 48/);
  assert.match(feed.pointProblem({ big: "x", says: "y", clause: "99.9" }, parts), /is gone/);
});

test("each policy carries its date and all its text", () => {
  for (const policy of feed.policyList()) {
    assert.match(policy.lastUpdatedIso, /^\d{4}-\d\d-\d\d$/, policy.key);
    const { parts } = feed.policyWords(policy.key);
    assert.ok(parts.length > 5 && parts.every((part) => part.lines.length), policy.key);
  }
  assert.equal(feed.policyWords("nothing"), null);
});
