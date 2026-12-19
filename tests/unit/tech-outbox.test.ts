import { describe, expect, it } from "vitest";
import { applyResults, fitWithin, hoursBetween, nextBatch, type OutboxItem } from "@/lib/tech-outbox";

const arrive = (id: string, visitId: string, t: string): OutboxItem => ({ id, type: "arrive", visitId, at: t, createdAt: t });
const report = (id: string, visitId: string, t: string): OutboxItem => ({ id, type: "report", visitId, payload: { clientId: id, visitId }, createdAt: t });

describe("technician outbox", () => {
  it("sends arrivals before the report of the same visit and one report per batch", () => {
    const items = [report("r1", "v1", "2026-06-01T10:00:00Z"), arrive("a1", "v1", "2026-06-01T08:00:00Z"), report("r2", "v2", "2026-06-01T11:00:00Z")];
    const b = nextBatch(items);
    expect(b.map((i) => i.id)).toEqual(["a1", "r1"]);
  });
  it("holds a report back if its arrival is beyond the batch limit", () => {
    const items = [arrive("a0", "v0", "2026-06-01T07:00:00Z"), arrive("a1", "v1", "2026-06-01T08:00:00Z"), report("r1", "v1", "2026-06-01T10:00:00Z")];
    expect(nextBatch(items, 1).map((i) => i.id)).toEqual(["a0"]);
  });
  it("skips failed items", () => {
    const items = [{ ...report("r1", "v1", "2026-06-01T10:00:00Z"), failed: true } as OutboxItem, report("r2", "v2", "2026-06-01T11:00:00Z")];
    expect(nextBatch(items).map((i) => i.id)).toEqual(["r2"]);
  });
  it("removes accepted items, keeps server errors for retry and flags business errors", () => {
    const items = [arrive("a1", "v1", "t1"), report("r1", "v1", "t2"), report("r2", "v2", "t3"), report("r3", "v3", "t4")];
    const res = applyResults(items, [
      { id: "a1", ok: true }, { id: "r1", ok: true, docNo: "SR/26-27/0001" },
      { id: "r2", ok: false, error: "Server error; will retry.", retry: true }, { id: "r3", ok: false, error: "already filed" },
    ]);
    expect(res.filed).toEqual([{ visitId: "v1", docNo: "SR/26-27/0001" }]);
    expect(res.items.map((i) => [i.id, i.failed])).toEqual([["r2", false], ["r3", true]]);
    expect(res.failed.map((i) => i.error)).toEqual(["already filed"]);
  });
  it("drops an arrival the server rejects (visit moved on)", () => {
    expect(applyResults([arrive("a1", "v1", "t")], [{ id: "a1", ok: false, error: "x" }]).items).toEqual([]);
  });
  it("leaves unanswered items untouched", () => {
    const items = [report("r1", "v1", "t")];
    expect(applyResults(items, []).items).toEqual(items);
  });
  it("rounds hours on site to the half hour", () => {
    expect(hoursBetween("2026-06-01T09:00:00Z", "2026-06-01T15:20:00Z")).toBe("6.5");
    expect(hoursBetween("2026-06-01T09:00:00Z", "2026-06-01T09:05:00Z")).toBe("0.5");
    expect(hoursBetween("2026-06-01T10:00:00Z", "2026-06-01T09:00:00Z")).toBe("0.5");
  });
  it("scales photos down to the longest side", () => {
    expect(fitWithin(4000, 3000)).toEqual({ w: 1280, h: 960 });
    expect(fitWithin(800, 600)).toEqual({ w: 800, h: 600 });
  });
});
