import { createRequire, register } from "node:module";
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

register(new URL("./loader.mjs", import.meta.url).href, pathToFileURL("./"));

// tsx may compile a server-only import down to a CJS require, which the ESM
// resolve hook does not see. Patch the CJS resolver too.
const require = createRequire(import.meta.url);
const Module = require("module");
const stub = join(dirname(require.resolve("./register.mjs")), "server-only-stub.cjs");
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === "server-only") return stub;
  return orig.call(this, request, parent, isMain, options);
};
