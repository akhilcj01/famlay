/** Resolve `server-only` to a no-op so we can import app lib code via tsx. */
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const stub = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "server-only-stub.mjs")).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return { shortCircuit: true, url: stub, format: "module" };
  return nextResolve(specifier, context);
}
