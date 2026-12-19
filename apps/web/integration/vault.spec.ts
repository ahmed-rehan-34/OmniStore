import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import {
  S3Client,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

// Real API, Auth, database and S3-compatible storage. No page.route interception.
const admin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const storage = new S3Client({
  endpoint: process.env.MINIO_ENDPOINT,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.MINIO_ACCESS_KEY!,
    secretAccessKey: process.env.MINIO_SECRET_KEY!,
  },
});
const users: { id: string; email: string; password: string }[] = [];
const passphrase = randomBytes(24).toString("base64url");

test.beforeAll(async () => {
  for (let index = 0; index < 2; index++) {
    const email = `omnistore-e2e-${randomUUID()}@example.com`;
    const password = randomBytes(30).toString("base64url");
    const result = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (result.error || !result.data.user)
      throw new Error(
        "Could not create a disposable integration account. Verify the backend Supabase configuration.",
      );
    users.push({ id: result.data.user.id, email, password });
  }
});

test.afterAll(async () => {
  // Restrict every cleanup operation to accounts created by THIS test run.
  const ids = users.map((user) => user.id);
  if (ids.length) {
    const { data, error } = await admin
      .from("files")
      .select("object_key, provider")
      .in("owner_id", ids);
    if (error)
      throw new Error(
        "Could not inspect disposable integration files for cleanup.",
      );
    for (const row of data || []) {
      if (
        row.provider !== "minio" ||
        !ids.some((id) => row.object_key.startsWith(id + "/"))
      ) {
        throw new Error(
          "Refusing cleanup outside this run's disposable MinIO accounts.",
        );
      }
      await storage.send(
        new DeleteObjectCommand({
          Bucket: process.env.MINIO_BUCKET,
          Key: row.object_key,
        }),
      );
    }
    for (const user of users) {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error)
        throw new Error("Disposable integration account cleanup failed.");
    }
  }
  storage.destroy();
});

async function signIn(page: Page, index = 0) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(users[index].email);
  await page.getByLabel("Account password").fill(users[index].password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function createVault(page: Page) {
  await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
  await page.getByLabel("Confirm passphrase", { exact: true }).fill(passphrase);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create vault", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Personal vault", exact: true }),
  ).toBeVisible();
}
async function unlock(page: Page) {
  await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Personal vault", exact: true }),
  ).toBeVisible();
}
async function upload(page: Page, name: string, bytes: Buffer) {
  await page.getByRole("button", { name: "Upload file", exact: true }).click();
  await page
    .getByLabel("Choose a file", { exact: true })
    .setInputFiles({
      name,
      mimeType: "application/octet-stream",
      buffer: bytes,
    });
  await page
    .getByRole("button", { name: "Encrypt & upload", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: `Details for ${name}`, exact: true }),
  ).toBeVisible();
}
async function downloadOriginal(page: Page, name: string): Promise<Buffer> {
  await page
    .getByRole("button", { name: `Details for ${name}`, exact: true })
    .click();
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const download = await event;
  expect(download.suggestedFilename()).toBe(name);
  const bytes = await readFile((await download.path())!);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  return bytes;
}

test("real account, encrypted upload/list/download/export/delete and cross-user isolation", async ({
  page,
  browser,
}) => {
  const originals = new Map([
    [
      "integration notes.txt",
      Buffer.from("OmniStore live integration\n\u0627\u062d\u0645\u062f\n"),
    ],
    ["integration binary.bin", randomBytes(65537)],
  ]);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page);
  await createVault(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  for (const [name, bytes] of originals) await upload(page, name, bytes);

  const { data: rows, error } = await admin
    .from("files")
    .select(
      "id, owner_id, encrypted_name, object_key, size_bytes, status, provider",
    )
    .eq("owner_id", users[0].id);
  if (error) throw new Error("Could not inspect this run's uploaded metadata.");
  expect(rows).toHaveLength(2);
  for (const row of rows!) {
    expect(row.provider).toBe("minio");
    expect(row.status).toBe("available");
    expect(row.encrypted_name).not.toContain("integration notes");
    const stored = await storage.send(
      new GetObjectCommand({
        Bucket: process.env.MINIO_BUCKET,
        Key: row.object_key,
      }),
    );
    const ciphertext = Buffer.from(await stored.Body!.transformToByteArray());
    expect(ciphertext.length).toBe(Number(row.size_bytes));
    expect(ciphertext.includes(Buffer.from("OmniStore live integration"))).toBe(
      false,
    );
  }
  await page.reload();
  await signIn(page);
  await unlock(page);
  for (const [name, bytes] of originals)
    expect(await downloadOriginal(page, name)).toEqual(bytes);

  await page
    .getByRole("button", { name: "Storage providers", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Estimated storage cost" }),
  ).toContainText("Across 2 files");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Export files", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "I understand that the exported ZIP contains unencrypted files.",
    })
    .check();
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download ZIP", exact: true }).click();
  const archive = await event;
  const zip = unzipSync(
    new Uint8Array(await readFile((await archive.path())!)),
  );
  expect(Object.keys(zip).sort()).toEqual([...originals.keys()].sort());
  for (const [name, bytes] of originals)
    expect(Buffer.from(zip[name])).toEqual(bytes);

  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await signIn(other, 1);
    await createVault(other);
    await expect(
      other.getByRole("button", {
        name: "Details for integration notes.txt",
        exact: true,
      }),
    ).toHaveCount(0);
    const client = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const signed = await client.auth.signInWithPassword({
      email: users[1].email,
      password: users[1].password,
    });
    if (signed.error || !signed.data.session)
      throw new Error("Disposable secondary account sign-in failed.");
    for (const method of ["GET", "DELETE"]) {
      const endpoint =
        method === "GET"
          ? `files/download?id=${rows![0].id}`
          : `files?id=${rows![0].id}`;
      const response = await other.request.fetch(
        `http://127.0.0.1:5175/api/vault/${endpoint}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${signed.data.session.access_token}`,
          },
        },
      );
      expect(response.status()).toBe(404);
    }
    await client.auth.signOut({ scope: "local" });
  } finally {
    await otherContext.close();
  }

  await page
    .getByRole("button", {
      name: "Details for integration notes.txt",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Delete file", exact: true }).click();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Details for integration notes.txt",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Storage providers", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Estimated storage cost" }),
  ).toContainText("Across 1 file");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  const remaining = await admin
    .from("files")
    .select("id")
    .eq("owner_id", users[0].id);
  expect(remaining.data).toHaveLength(1);
  const deleted = rows!.find(
    (row) => !remaining.data!.some((item) => item.id === row.id),
  )!;
  let missing = false;
  try {
    await storage.send(
      new HeadObjectCommand({
        Bucket: process.env.MINIO_BUCKET,
        Key: deleted.object_key,
      }),
    );
  } catch (failure) {
    missing =
      (failure as { $metadata?: { httpStatusCode?: number } }).$metadata
        ?.httpStatusCode === 404;
  }
  expect(missing).toBe(true);
  const keys = await admin
    .from("file_keys")
    .select("file_id")
    .eq("file_id", deleted.id);
  expect(keys.data).toEqual([]);
  expect(errors).toEqual([]);
});
