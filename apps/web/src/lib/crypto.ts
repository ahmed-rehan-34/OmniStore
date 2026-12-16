import type { VaultRecord } from "shared";
import { MAX_FILE_BYTES } from "./files";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const ITERATIONS = 600_000;
const KEY_ALGORITHM = { name: "AES-GCM", length: 256 };
const VAULT_USAGES: KeyUsage[] = ["encrypt", "decrypt", "wrapKey", "unwrapKey"];

interface Envelope {
  v: 1;
  iv: string;
  data: string;
  iterations?: number;
}

function base64(data: ArrayBuffer | Uint8Array<ArrayBuffer>): string {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function unbase64(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text))
    throw new Error("Invalid encryption data.");
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

function readEnvelope(text: string): Envelope {
  if (text.length > 32_768) throw new Error("Invalid encryption data.");
  const value: unknown = JSON.parse(text);
  if (
    !value ||
    typeof value !== "object" ||
    !("v" in value) ||
    value.v !== 1 ||
    !("iv" in value) ||
    typeof value.iv !== "string" ||
    !("data" in value) ||
    typeof value.data !== "string" ||
    ("iterations" in value && value.iterations !== ITERATIONS)
  ) {
    throw new Error("Unsupported encryption format.");
  }
  return {
    v: 1,
    iv: value.iv,
    data: value.data,
    ...("iterations" in value ? { iterations: ITERATIONS } : {}),
  };
}

function algorithm(iv: Uint8Array<ArrayBuffer>, purpose: string): AesGcmParams {
  if (iv.byteLength !== 12) throw new Error("Invalid encryption nonce.");
  return {
    name: "AES-GCM",
    iv,
    tagLength: 128,
    additionalData: encoder.encode(`omnistore:${purpose}:v1`),
  };
}

async function passphraseKey(
  passphrase: string,
  salt: string,
): Promise<CryptoKey> {
  const saltBytes = unbase64(salt);
  if (saltBytes.byteLength !== 16) throw new Error("Invalid vault salt.");
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes,
      iterations: ITERATIONS,
    },
    material,
    KEY_ALGORITHM,
    false,
    ["wrapKey", "unwrapKey"],
  );
}

async function wrap(
  key: CryptoKey,
  wrappingKey: CryptoKey,
  purpose: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.wrapKey(
    "raw",
    key,
    wrappingKey,
    algorithm(iv, purpose),
  );
  return JSON.stringify({ v: 1, iv: base64(iv), data: base64(data) });
}

async function unwrap(
  text: string,
  wrappingKey: CryptoKey,
  purpose: string,
  usages: KeyUsage[],
) {
  const envelope = readEnvelope(text);
  return crypto.subtle.unwrapKey(
    "raw",
    unbase64(envelope.data),
    wrappingKey,
    algorithm(unbase64(envelope.iv), purpose),
    KEY_ALGORITHM,
    false,
    usages,
  );
}

export async function createVault(
  passphrase: string,
): Promise<{ record: VaultRecord; key: CryptoKey }> {
  if (passphrase.length < 12)
    throw new Error("Use a vault passphrase of at least 12 characters.");
  const kdfSalt = base64(crypto.getRandomValues(new Uint8Array(16)));
  const wrappingKey = await passphraseKey(passphrase, kdfSalt);
  const extractableKey = await crypto.subtle.generateKey(
    KEY_ALGORITHM,
    true,
    VAULT_USAGES,
  );
  const envelope = readEnvelope(
    await wrap(extractableKey, wrappingKey, "vault"),
  );
  const record = {
    kdfSalt,
    wrappedVaultKey: JSON.stringify({ ...envelope, iterations: ITERATIONS }),
  };
  // Only the wrapped copy leaves this module; the active key cannot be exported.
  const key = await unwrap(
    record.wrappedVaultKey,
    wrappingKey,
    "vault",
    VAULT_USAGES,
  );
  return { record, key };
}

export async function unlockVault(
  passphrase: string,
  record: VaultRecord,
): Promise<CryptoKey> {
  try {
    const envelope = readEnvelope(record.wrappedVaultKey);
    if (envelope.iterations !== ITERATIONS)
      throw new Error("Unsupported vault format.");
    return await unwrap(
      record.wrappedVaultKey,
      await passphraseKey(passphrase, record.kdfSalt),
      "vault",
      VAULT_USAGES,
    );
  } catch {
    throw new Error(
      "Could not unlock this vault. Check your passphrase; incompatible or damaged vault data can also cause this.",
    );
  }
}

export async function decryptName(
  encryptedName: string,
  vaultKey: CryptoKey,
): Promise<string> {
  const envelope = readEnvelope(encryptedName);
  const plaintext = await crypto.subtle.decrypt(
    algorithm(unbase64(envelope.iv), "name"),
    vaultKey,
    unbase64(envelope.data),
  );
  const name = decoder.decode(plaintext);
  if (!name || name.length > 1024) throw new Error("Invalid filename.");
  return name;
}

export async function encryptFile(file: File, vaultKey: CryptoKey) {
  if (file.size === 0 || file.size > MAX_FILE_BYTES) {
    throw new Error(
      "Choose a non-empty file smaller than 100 MiB (including its encryption tag).",
    );
  }
  if (!file.name || file.name.length > 1024)
    throw new Error("The filename is too long.");
  const fileKey = await crypto.subtle.generateKey(KEY_ALGORITHM, true, [
    "encrypt",
    "decrypt",
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const nameIv = crypto.getRandomValues(new Uint8Array(12));
  const [bytes, name, wrappedKey] = await Promise.all([
    crypto.subtle.encrypt(
      algorithm(iv, "file"),
      fileKey,
      await file.arrayBuffer(),
    ),
    crypto.subtle.encrypt(
      algorithm(nameIv, "name"),
      vaultKey,
      encoder.encode(file.name),
    ),
    wrap(fileKey, vaultKey, "key"),
  ]);
  return {
    bytes,
    encryptedName: JSON.stringify({
      v: 1,
      iv: base64(nameIv),
      data: base64(name),
    }),
    wrappedKey,
    iv: base64(iv),
  };
}

export async function decryptFile(
  bytes: ArrayBuffer,
  wrappedKey: string,
  iv: string,
  vaultKey: CryptoKey,
): Promise<ArrayBuffer> {
  const key = await unwrap(wrappedKey, vaultKey, "key", ["decrypt"]);
  return crypto.subtle.decrypt(algorithm(unbase64(iv), "file"), key, bytes);
}
