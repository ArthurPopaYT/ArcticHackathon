import crypto from "crypto";
import zlib from "zlib";
import { promisify } from "util";
import type { ScanReport } from "@/types/dossier";

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

function getDerivedKey(): Buffer {
  const secret =
    process.env.CREEM_WEBHOOK_SECRET ||
    process.env.CREEM_API_KEY ||
    process.env.ANTHROPIC_API_KEY ||
    "verifyr-local-dev-secret";
  return crypto.createHash("sha256").update(secret).digest();
}

export async function sealReport(report: ScanReport): Promise<string> {
  const key = getDerivedKey();
  const { sealedReport: _omit, ...cleanReport } = report;
  void _omit;
  const compressed = await gzip(JSON.stringify(cleanReport));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export async function unsealReport(
  token: string,
  expectedId: string
): Promise<ScanReport | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, encB64] = parts;
    const key = getDerivedKey();
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const encrypted = Buffer.from(encB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const compressed = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const json = await gunzip(compressed);
    const parsed: ScanReport = JSON.parse(json.toString("utf-8"));
    if (!parsed || parsed.id !== expectedId) return null;
    return parsed;
  } catch {
    return null;
  }
}
