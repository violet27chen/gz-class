import { register } from "node:module";

// Match Wrangler Text handling for worker CSS when tests run directly in Node.
register("./worker-test-text-loader.mjs", import.meta.url);
