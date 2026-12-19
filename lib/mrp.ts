import Decimal from "decimal.js";

/**
 * MRP (pure). Explodes BOMs to purchasable components and nets the gross
 * requirement of open work orders against stock, open POs and open indents.
 */
export type BomLine = { itemId: string; qty: Decimal.Value; stage?: string | null; altItemIds?: string[] };
export type BomMap = Map<string, { name?: string; lines: BomLine[] }>;
export type Requirement = { itemId: string; qtyPer: string; qty: string; path: string | null; stage: string | null; altItemIds: string[] };

/**
 * Multi-level explosion. A component that has its own BOM is a sub-assembly and is
 * exploded further; quantities multiply down the levels. Same item on the same path is merged.
 */
export function explodeBom(itemId: string, qty: Decimal.Value, boms: BomMap, path: string[] = [], seen: string[] = []): Requirement[] {
  const bom = boms.get(itemId);
  if (!bom) return [];
  if (seen.includes(itemId)) throw new Error(`BOM loop: ${[...seen, itemId].join(" → ")}`);
  const out: Requirement[] = [];
  const q = new Decimal(qty);
  for (const l of bom.lines) {
    const need = q.mul(l.qty);
    const sub = boms.get(l.itemId);
    if (sub && sub.lines.length) {
      out.push(...explodeBom(l.itemId, need, boms, [...path, sub.name ?? l.itemId], [...seen, itemId]));
    } else {
      out.push({ itemId: l.itemId, qtyPer: new Decimal(l.qty).mul(path.length ? 1 : 1).toFixed(3), qty: need.toFixed(3), path: path.length ? path.join(" › ") : null, stage: l.stage ?? null, altItemIds: l.altItemIds ?? [] });
    }
  }
  // merge duplicates (same item, same path)
  const merged = new Map<string, Requirement>();
  for (const r of out) {
    const k = `${r.itemId}|${r.path ?? ""}`;
    const prev = merged.get(k);
    if (prev) merged.set(k, { ...prev, qty: new Decimal(prev.qty).add(r.qty).toFixed(3) });
    else merged.set(k, r);
  }
  // qtyPer relative to one finished unit
  return [...merged.values()].map((r) => ({ ...r, qtyPer: q.gt(0) ? new Decimal(r.qty).div(q).toDecimalPlaces(3).toFixed(3) : r.qtyPer }));
}

export type Demand = { itemId: string; qty: Decimal.Value; workOrderId?: string; workOrderNo?: string };
export type Supply = { onHand: Decimal.Value; onOrder: Decimal.Value; indented: Decimal.Value; reorderLevel?: Decimal.Value | null };
export type Shortage = {
  itemId: string; gross: string; onHand: string; onOrder: string; indented: string; net: string;
  /** what to indent now: shortage, topped up to the reorder level */
  suggest: string; reason: "SHORTAGE" | "REORDER" | null; workOrders: string[];
};

export function netRequirements(demand: Demand[], supply: Map<string, Supply>, reorderItems: string[] = []): Shortage[] {
  const gross = new Map<string, { qty: Decimal; wos: Set<string> }>();
  for (const d of demand) {
    const g = gross.get(d.itemId) ?? { qty: new Decimal(0), wos: new Set<string>() };
    g.qty = g.qty.add(d.qty);
    if (d.workOrderNo) g.wos.add(d.workOrderNo);
    gross.set(d.itemId, g);
  }
  for (const id of reorderItems) if (!gross.has(id)) gross.set(id, { qty: new Decimal(0), wos: new Set() });
  const out: Shortage[] = [];
  for (const [itemId, g] of gross) {
    const s = supply.get(itemId) ?? { onHand: 0, onOrder: 0, indented: 0 };
    const available = new Decimal(s.onHand).add(s.onOrder).add(s.indented);
    const net = g.qty.sub(available);
    const projected = available.sub(g.qty);
    const reorder = s.reorderLevel != null ? new Decimal(s.reorderLevel) : null;
    let suggest = Decimal.max(0, net);
    let reason: Shortage["reason"] = net.gt(0) ? "SHORTAGE" : null;
    if (reorder && reorder.gt(0) && projected.lt(reorder)) {
      suggest = reorder.sub(projected); // brings projected stock back to the reorder level
      reason = reason ?? "REORDER";
    }
    out.push({
      itemId, gross: g.qty.toFixed(3), onHand: new Decimal(s.onHand).toFixed(3), onOrder: new Decimal(s.onOrder).toFixed(3), indented: new Decimal(s.indented).toFixed(3),
      net: Decimal.max(0, net).toFixed(3), suggest: suggest.toFixed(3), reason, workOrders: [...g.wos],
    });
  }
  return out.sort((a, b) => (b.reason ? 1 : 0) - (a.reason ? 1 : 0) || new Decimal(b.net).cmp(a.net));
}
