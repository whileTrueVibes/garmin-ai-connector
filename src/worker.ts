// Worker entry (wrangler.jsonc "main"). Keep only the default export here:
// workerd treats every named export of the main module as an entrypoint and refuses non-handlers.
import { createWorker, warmUp } from "./worker/app.js";

// Global scope: pay the one-time startup CPU at isolate load, not in the first request (task 007b).
warmUp();

export default createWorker();
