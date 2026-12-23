import { describe, expect, expectTypeOf, it } from "vitest";
import { ApiError, compose, createClient, renders } from "./index";

// The stream response schema describes the whole body, so a per-event schema there would type this as one parsed event.
describe.each([
  ["renders.streamRender", renders.streamRender],
  ["compose.streamCompose", compose.streamCompose],
])("%s", (_name, stream) => {
  it("is typed and returned as the raw text/event-stream body", async () => {
    const body = 'event: progress\ndata: {"phase":"encoding","percent":0.5}\n\nevent: complete\ndata: {"outputUrl":null,"outputExpiresAt":null,"duration":null}\n\n';
    createClient({
      baseUrl: "https://api.example/v1",
      fetch: (() => Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }))) as typeof fetch,
    });

    const result = await stream("prj_1", "job_1");

    expectTypeOf(stream).returns.resolves.toEqualTypeOf<string>();
    expect(result).toBe(body);
  });
  it("preserves structured API failures", async () => {
    createClient({
      baseUrl: "https://api.example/v1",
      fetch: (() => Promise.resolve(Response.json(
        { error: { code: "not_found", message: "Job not found" } },
        { status: 404, headers: { "x-request-id": "req_stream" } },
      ))) as typeof fetch,
    });

    const result = stream("prj_1", "missing");
    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({
      status: 404, code: "not_found", requestId: "req_stream",
    });
  });
});
