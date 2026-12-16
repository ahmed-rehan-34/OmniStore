import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  createVault,
  decryptFile,
  decryptName,
  encryptFile,
  unlockVault,
} from "./crypto";
import { MAX_FILE_BYTES } from "./files";

const passphrase = "a disposable test passphrase";
let vault: Awaited<ReturnType<typeof createVault>>;
before(async () => {
  vault = await createVault(passphrase);
});

test("vault unlock recovers the same non-exportable key without persisting the passphrase", async () => {
  const key = await unlockVault(passphrase, vault.record);
  assert.equal(key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("raw", key));
  assert.ok(!JSON.stringify(vault.record).includes(passphrase));
  const encrypted = await encryptFile(
    new File(["private contents"], "report.pdf"),
    vault.key,
  );
  assert.equal(await decryptName(encrypted.encryptedName, key), "report.pdf");
  assert.equal(
    new TextDecoder().decode(
      await decryptFile(
        encrypted.bytes,
        encrypted.wrappedKey,
        encrypted.iv,
        key,
      ),
    ),
    "private contents",
  );
});

test("wrong passphrases, modified vault keys and unsupported versions are rejected", async () => {
  await assert.rejects(
    unlockVault("the wrong passphrase", vault.record),
    /Could not unlock/,
  );
  const envelope = JSON.parse(vault.record.wrappedVaultKey);
  const changed = Buffer.from(envelope.data, "base64");
  changed[0] ^= 1;
  await assert.rejects(
    unlockVault(passphrase, {
      ...vault.record,
      wrappedVaultKey: JSON.stringify({
        ...envelope,
        data: changed.toString("base64"),
      }),
    }),
  );
  await assert.rejects(
    unlockVault(passphrase, {
      ...vault.record,
      wrappedVaultKey: JSON.stringify({ ...envelope, v: 2 }),
    }),
  );
  await assert.rejects(
    unlockVault(passphrase, { ...vault.record, kdfSalt: "!invalid!" }),
  );
});

test("binary contents and Unicode filenames round-trip with only a 16-byte payload tag", async () => {
  const original = new Uint8Array(1024 * 1024);
  for (let offset = 0; offset < original.length; offset += 65536)
    crypto.getRandomValues(original.subarray(offset, offset + 65536));
  const file = new File(
    [original],
    "\u0627\u062d\u0645\u062f \u2014 notes \u{1f4c4}.zip",
  );
  const encrypted = await encryptFile(file, vault.key);
  assert.equal(encrypted.bytes.byteLength, original.byteLength + 16);
  assert.notDeepEqual(
    new Uint8Array(encrypted.bytes).subarray(0, 100),
    original.subarray(0, 100),
  );
  assert.equal(
    await decryptName(encrypted.encryptedName, vault.key),
    file.name,
  );
  assert.deepEqual(
    new Uint8Array(
      await decryptFile(
        encrypted.bytes,
        encrypted.wrappedKey,
        encrypted.iv,
        vault.key,
      ),
    ),
    original,
  );
});

test("tampered ciphertext, nonces and wrapped keys fail authentication", async () => {
  const encrypted = await encryptFile(
    new File(["secret"], "secret.txt"),
    vault.key,
  );
  const altered = encrypted.bytes.slice(0);
  new Uint8Array(altered)[0] ^= 1;
  await assert.rejects(
    decryptFile(altered, encrypted.wrappedKey, encrypted.iv, vault.key),
  );
  await assert.rejects(
    decryptFile(
      encrypted.bytes,
      encrypted.wrappedKey,
      btoa("000000000000"),
      vault.key,
    ),
  );
  await assert.rejects(
    decryptFile(
      encrypted.bytes,
      encrypted.encryptedName,
      encrypted.iv,
      vault.key,
    ),
  );
  await assert.rejects(decryptName(encrypted.wrappedKey, vault.key));
});

test("repeated uploads use independent file keys and fresh nonces", async () => {
  const file = new File(["same contents"], "same.txt");
  const first = await encryptFile(file, vault.key);
  const second = await encryptFile(file, vault.key);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.encryptedName, second.encryptedName);
  assert.notEqual(first.wrappedKey, second.wrappedKey);
  assert.notDeepEqual(first.bytes, second.bytes);
});

test("empty and oversized files are rejected before they are read", async () => {
  await assert.rejects(
    encryptFile(new File([], "empty.txt"), vault.key),
    /non-empty/,
  );
  const oversized = new File(["small"], "oversized.txt");
  Object.defineProperty(oversized, "size", { value: MAX_FILE_BYTES + 1 });
  Object.defineProperty(oversized, "arrayBuffer", {
    value: () => {
      throw new Error("should not read");
    },
  });
  await assert.rejects(encryptFile(oversized, vault.key), /100 MiB/);
  await assert.rejects(createVault("too short"), /12 characters/);
});
