import { describe, expect, expectTypeOf, it } from "vitest";
import { compose, createClient, renders } from "./index";

// The stream response schema describes the whole body, so a per-event schema there would type this as one parsed event.
describe("generated SSE methods", () => {
  it.each([
    ["renders.streamRender", () => renders.streamRender("prj_1", "rnd_1")],
    ["compose.streamCompose", () => compose.streamCompose("prj_1", "compose_1")],
  ] as const)("%s is typed and returned as the raw text/event-stream body", async (_name, stream) => {
    const body = 'event: progress\ndata: {"phase":"encoding","percent":0.5}\n\nevent: complete\ndata: {"outputUrl":null,"outputExpiresAt":null,"duration":null}\n\n';
    createClient({
      baseUrl: "https://api.example/v1",
      fetch: (() => Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }))) as typeof fetch,
    });

    const result = await stream();

    expectTypeOf(renders.streamRender).returns.resolves.toEqualTypeOf<string>();
    expectTypeOf(compose.streamCompose).returns.resolves.toEqualTypeOf<string>();
    expect(result).toBe(body);
  });
});
