import assert from "node:assert/strict";
import { before, test, type TestContext } from "node:test";
import { unzipSync } from "fflate";
import type { FileSummary } from "shared";
import { createVaultApi } from "./api";
import { createVault, encryptFile } from "./crypto";
import { exportFiles, exportFilename, MAX_EXPORT_BYTES } from "./export";

let key: CryptoKey;
before(async () => {
  key = (await createVault("disposable export test passphrase")).key;
});

async function fixture(t: TestContext) {
  const names = [
    "report.txt",
    "report.txt",
    "\u5199\u771f.png",
    "../notes.txt",
  ];
  const originals = names.map(
    (name, index) => new File([new Uint8Array([index, 0, 255, 13, 10])], name),
  );
  const encrypted = await Promise.all(
    originals.map((file) => encryptFile(file, key)),
  );
  const files: FileSummary[] = encrypted.map((item, index) => ({
    id: `file-${index}`,
    encryptedName: item.encryptedName,
    sizeBytes: item.bytes.byteLength,
    provider: "minio",
    status: "available",
    expiresAt: "2030-01-01T00:00:00Z",
    createdAt: new Date().toISOString(),
  }));
  const state = { corrupt: -1, downloads: 0 };
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url.startsWith("/api/vault/files/download")) {
        const index = Number(
          new URL(url, "https://app.test").searchParams
            .get("id")!
            .split("-")[1],
        );
        return Response.json({
          downloadUrl: `https://storage.test/${index}`,
          wrappedKey: encrypted[index].wrappedKey,
          iv: encrypted[index].iv,
          encryptedName: encrypted[index].encryptedName,
        });
      }
      assert.equal(new Headers(options.headers).get("authorization"), null);
      const index = Number(new URL(url).pathname.slice(1));
      state.downloads++;
      const data = encrypted[index].bytes.slice(0);
      if (state.corrupt === index) new Uint8Array(data)[0] ^= 1;
      return new Response(data);
    },
  );
  return {
    files,
    state,
    originals,
    api: createVaultApi(
      async () => "access-token",
      () => assert.fail("unexpected expiry"),
    ),
  };
}

test("ZIP export preserves binary originals, Unicode and duplicate filenames", async (t) => {
  const { files, originals, api } = await fixture(t);
  const progress: number[] = [];
  const blob = await exportFiles(
    api,
    key,
    files,
    new AbortController().signal,
    (update) => progress.push(update.completed),
  );
  assert.equal(blob.type, "application/zip");
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const names = [
    "report.txt",
    "report (2).txt",
    "\u5199\u771f.png",
    ".._notes.txt",
  ];
  assert.deepEqual(Object.keys(entries), names);
  for (const [index, name] of names.entries())
    assert.deepEqual(
      entries[name],
      new Uint8Array(await originals[index].arrayBuffer()),
    );
  assert.equal(progress.at(-1), 4);
});

test("one corrupted file rejects the whole export", async (t) => {
  const { files, state, api } = await fixture(t);
  state.corrupt = 1;
  await assert.rejects(
    exportFiles(api, key, files, new AbortController().signal, () => undefined),
    /authenticated or decrypted/,
  );
  assert.equal(state.downloads, 2);
});

test("cancelling after one file prevents subsequent storage requests", async (t) => {
  const { files, state, api } = await fixture(t);
  const controller = new AbortController();
  await assert.rejects(
    exportFiles(api, key, files, controller.signal, (update) => {
      if (update.completed === 1) controller.abort();
    }),
  );
  assert.equal(state.downloads, 1);
});

test("invalid, duplicate, expired and oversized selections are rejected before any request", async (t) => {
  const { files, state, api } = await fixture(t);
  for (const selection of [
    [],
    [files[0], files[0]],
    [{ ...files[0], status: "pending" as const }],
    [{ ...files[0], expiresAt: "2000-01-01T00:00:00Z" }],
    [{ ...files[0], sizeBytes: MAX_EXPORT_BYTES + 1 }],
  ]) {
    await assert.rejects(
      exportFiles(
        api,
        key,
        selection,
        new AbortController().signal,
        () => undefined,
      ),
    );
  }
  assert.equal(state.downloads, 0);
});

test("archive names are flat, portable and unique ignoring case", () => {
  const used = new Set<string>();
  const values = [
    "../report.txt",
    "REPORT.TXT",
    "report.txt",
    "CON.txt",
    "..",
    "folder\\secret.txt",
    "\u00e9.txt",
    "e\u0301.txt",
  ];
  const names = values.map((name) => exportFilename(name, used));
  assert.equal(names[2], "report (2).txt");
  assert.equal(names[3], "_CON.txt");
  assert.equal(names[4], "file");
  assert.equal(names[7], "\u00e9 (2).txt");
  for (const name of names) assert.ok(!/[\\/\x00-\x1f<>:"|?*]/.test(name));
  assert.equal(
    new Set(names.map((name) => name.toLowerCase())).size,
    values.length,
  );
});
