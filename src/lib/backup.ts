import { parseSecretsText } from "./parseSecrets.ts";

const encoder = new TextEncoder();
const header = encoder.encode("Inception:1\n");

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

export async function sealTemplate(name: string, json: string, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const data = encoder.encode(JSON.stringify({ name, json }));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return new Blob([header, salt, iv, encrypted], { type: "application/octet-stream" });
}

export async function openTemplate(file: Blob, password: string) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (!header.every((byte, i) => byte === data[i])) throw new Error("文件格式不正确");
  const offset = header.length;
  const key = await deriveKey(password, data.slice(offset, offset + 16));
  const iv = data.slice(offset + 16, offset + 28);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data.slice(offset + 28));
  const { name, json } = JSON.parse(new TextDecoder().decode(plain));
  if (typeof name !== "string" || typeof json !== "string" || !name.trim() || !json.trim()) {
    throw new Error("模板内容无效");
  }
  parseSecretsText(json);
  return { name, json };
}
