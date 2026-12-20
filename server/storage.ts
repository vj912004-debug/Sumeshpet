import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Object storage. Uses S3-compatible storage (AWS S3, Cloudflare R2, MinIO)
 * when S3_BUCKET is set; otherwise files go to ./storage on local disk
 * (development and single-server installs).
 */
const bucket = process.env.S3_BUCKET;
let client: S3Client | null = null;
function s3() {
  if (!client) {
    client = new S3Client({
      region: process.env.S3_REGION ?? "auto",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: !!process.env.S3_ENDPOINT,
      credentials: process.env.S3_ACCESS_KEY_ID ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "" } : undefined,
    });
  }
  return client;
}
// Vercel functions can only write to /tmp (temporary); set S3_BUCKET there for lasting files.
const LOCAL_ROOT = path.resolve(process.env.LOCAL_STORAGE_DIR ?? (process.env.VERCEL ? path.join(os.tmpdir(), "storage") : "./storage"));
const safe = (key: string) => {
  const p = path.resolve(LOCAL_ROOT, key);
  if (!p.startsWith(LOCAL_ROOT + path.sep)) throw new Error("Invalid storage key");
  return p;
};

export async function putObject(key: string, body: Buffer, contentType: string) {
  if (bucket) {
    await s3().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    return;
  }
  const p = safe(key);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, body);
}

export async function getObject(key: string): Promise<Buffer> {
  if (bucket) {
    const r = await s3().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  return readFile(safe(key));
}

export async function deleteObject(key: string) {
  if (bucket) {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return;
  }
  await unlink(safe(key)).catch(() => undefined);
}
