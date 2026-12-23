import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "orval";

const ROOT = dirname(fileURLToPath(import.meta.url));
const OPENAPI = join(ROOT, "packages", "api-contract", "dist", "openapi.json");
const SDK_GENERATED = join(ROOT, "packages", "sdk", "src", "generated");
const REQUEST_MUTATOR = {
  path: join(ROOT, "packages", "sdk", "src", "client.ts"),
  name: "request",
};

export default defineConfig({
  cueframe: {
    input: { target: OPENAPI },
    output: {
      mode: "tags-split",
      target: join(SDK_GENERATED, "index.ts"),
      tsconfig: join(ROOT, "packages", "sdk", "tsconfig.json"),
      schemas: join(SDK_GENERATED, "models"),
      packageJson: join(ROOT, "packages", "sdk", "package.json"),
      client: "fetch",
      httpClient: "fetch",
      baseUrl: "",
      override: {
        mutator: REQUEST_MUTATOR,
        fetch: { includeHttpResponseReturnType: false },
        operations: {
          // The mutator returns the whole SSE body as text. Infer its Promise<string>
          // instead of generating Orval's event iterator, which requires a raw Response.
          streamRender: { mutator: { ...REQUEST_MUTATOR, inferred: true } },
          streamCompose: { mutator: { ...REQUEST_MUTATOR, inferred: true } },
        },
      },
      clean: true,
      prettier: false,
      indexFiles: true,
    },
  },
  cueframeZod: {
    input: { target: OPENAPI },
    output: {
      mode: "tags-split",
      target: join(SDK_GENERATED, "zod", "index.ts"),
      tsconfig: join(ROOT, "packages", "sdk", "tsconfig.json"),
      schemas: join(SDK_GENERATED, "zod", "models"),
      packageJson: join(ROOT, "packages", "sdk", "package.json"),
      client: "zod",
      override: {
        zod: {
          version: 4,
          generateReusableSchemas: true,
          strict: { body: true },
          // Response validators are not generated: no consumer parses responses through them, and building
          // them at import was a third of the module's retained heap. The component models stay.
          generate: { param: true, query: true, header: true, body: true, response: false },
        },
      },
      clean: true,
      prettier: false,
      indexFiles: true,
    },
  },
});
