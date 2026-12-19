import "server-only";
import { randomUUID } from "node:crypto";
import { putObject } from "./storage";
import type { StoreFn } from "./services/service-calls";

/** Storage for files that arrive inside a record (site-report photos, signatures). */
export function storeFor(companyId: string, entity: string): StoreFn {
  return async (name, mime, data) => {
    if (data.length > 3 * 1024 * 1024) throw new Error("File too large");
    const key = `${companyId}/${entity}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}-${name.replace(/[^\w.\-]+/g, "_")}`;
    await putObject(key, data, mime);
    return { key, size: data.length, mime, name };
  };
}
