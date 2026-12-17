// Worker entry (wrangler.jsonc "main"). Keep only the default export here:
// workerd treats every named export of the main module as an entrypoint and refuses non-handlers.
import { createWorker } from "./worker/app.js";

export default createWorker();
