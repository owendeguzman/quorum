import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, readJsonBody } from "./body";

const post = (body: string, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
  new Request("https://quorum.test/api/act", { method: "POST", body, headers });

describe("reading a POST body", () => {
  it("parses JSON sent as JSON", async () => {
    expect(await readJsonBody(post('{"speed":10}'))).toEqual({ ok: true, body: { speed: 10 } });
  });

  it("accepts a charset on the content type", async () => {
    const result = await readJsonBody(post("{}", { "Content-Type": "application/json; charset=utf-8" }));
    expect(result.ok).toBe(true);
  });

  it("gives a null body for invalid JSON, so the route can say what's wrong", async () => {
    expect(await readJsonBody(post("not json"))).toEqual({ ok: true, body: null });
  });

  it("refuses anything that isn't sent as JSON (415)", async () => {
    const result = await readJsonBody(post("speed=10", { "Content-Type": "application/x-www-form-urlencoded" }));
    expect(result).toMatchObject({ ok: false, status: 415 });
    expect(await readJsonBody(post("{}", {}))).toMatchObject({ ok: false, status: 415 });
  });

  it("refuses a body over the limit (413)", async () => {
    const big = JSON.stringify({ padding: "x".repeat(MAX_BODY_BYTES) });
    expect(await readJsonBody(post(big))).toMatchObject({ ok: false, status: 413 });
  });

  it("refuses a body whose declared size is over the limit, before reading it", async () => {
    const result = await readJsonBody(
      post("{}", { "Content-Type": "application/json", "Content-Length": String(MAX_BODY_BYTES + 1) }),
    );
    expect(result).toMatchObject({ ok: false, status: 413 });
  });
});
