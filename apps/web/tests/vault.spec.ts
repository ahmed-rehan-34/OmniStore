import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import type { FileSummary, InitUploadRequest, VaultRecord } from "shared";
import { createVault, encryptFile } from "../src/lib/crypto";

const passphrase = "disposable vault passphrase";
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "ahmed@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const token = [
  Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
  Buffer.from(
    JSON.stringify({
      sub: user.id,
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url"),
  "testsignature",
].join(".");

interface StoredFile {
  summary: FileSummary;
  init: InitUploadRequest;
  bytes: Buffer;
}

/** Only HTTP is simulated. The rendered application and its Web Crypto are real. */
async function fixture(page: Page, seeded = false) {
  const state = {
    vault: null as VaultRecord | null,
    files: [] as StoredFile[],
    failList: false,
    failPut: false,
    failDelete: false,
    unauthorized: false,
    confirmations: 0,
    holdPut: false,
    releasePut: () => {},
    corruptGet: false,
    holdGet: false,
    releaseGet: () => {},
  };
  if (seeded) {
    const created = await createVault(passphrase);
    state.vault = created.record;
    const providers = ["b2", "r2", "minio"] as const;
    for (const [index, name] of [
      "Project proposal.pdf",
      "Workspace moodboard.png",
      "Website assets.zip",
    ].entries()) {
      const encrypted = await encryptFile(
        new File([new Uint8Array((index + 1) * 1500)], name),
        created.key,
      );
      state.files.push({
        summary: {
          id: `seed-${index}`,
          encryptedName: encrypted.encryptedName,
          sizeBytes: encrypted.bytes.byteLength,
          provider: providers[index],
          status: "available",
          createdAt: new Date().toISOString(),
          expiresAt: new Date(
            Date.now() + (index === 0 ? 3 : 90) * 86400000,
          ).toISOString(),
        },
        init: {
          ...encrypted,
          sizeBytes: encrypted.bytes.byteLength,
          retentionDays: 90,
          expectedReads: 1,
        },
        bytes: Buffer.from(encrypted.bytes),
      });
    }
  }
  await page.route("https://omnistore-test.supabase.co/**", async (route) => {
    if (route.request().url().includes("/token")) {
      await route.fulfill({
        json: {
          access_token: token,
          refresh_token: "disposable-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          user,
        },
      });
    } else if (route.request().url().includes("/signup")) {
      await route.fulfill({ json: user });
    } else await route.fulfill({ status: 204 });
  });
  await page.route("**/api/vault/**", async (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (state.unauthorized) {
      await route.fulfill({ status: 401, json: { error: "unauthorized" } });
      return;
    }
    if (url.pathname === "/api/vault/vault") {
      if (method === "PUT")
        state.vault = route.request().postDataJSON() as VaultRecord;
      await route.fulfill(
        state.vault
          ? { json: state.vault }
          : { status: 404, json: { error: "not_found" } },
      );
    } else if (url.pathname === "/api/vault/files/init") {
      const init = route.request().postDataJSON() as InitUploadRequest;
      expect(JSON.stringify(init)).not.toContain(passphrase);
      const id = `uploaded-${state.files.length}`;
      const expiresAt = new Date(
        Date.now() + init.retentionDays * 86400000,
      ).toISOString();
      state.files.push({
        init,
        bytes: Buffer.alloc(0),
        summary: {
          id,
          encryptedName: init.encryptedName,
          sizeBytes: init.sizeBytes,
          provider: "minio",
          status: "pending",
          createdAt: new Date().toISOString(),
          expiresAt,
        },
      });
      await route.fulfill({
        json: {
          fileId: id,
          provider: "minio",
          estimatedCostUsd: 0.000123,
          uploadUrl: `https://objects.omnistore.test/${id}`,
          expiresAt,
        },
      });
    } else if (url.pathname === "/api/vault/files/confirm") {
      state.confirmations++;
      const file = state.files.find(
        (entry) => entry.summary.id === route.request().postDataJSON().fileId,
      )!;
      expect(file.bytes.length).toBe(file.init.sizeBytes);
      file.summary.status = "available";
      await route.fulfill({
        json: { fileId: file.summary.id, status: "available" },
      });
    } else if (url.pathname === "/api/vault/files/download") {
      const file = state.files.find(
        (entry) => entry.summary.id === url.searchParams.get("id"),
      )!;
      await route.fulfill({
        json: {
          downloadUrl: `https://objects.omnistore.test/${file.summary.id}`,
          wrappedKey: file.init.wrappedKey,
          iv: file.init.iv,
          encryptedName: file.init.encryptedName,
        },
      });
    } else if (url.pathname === "/api/vault/files" && method === "DELETE") {
      const file = state.files.find(
        (entry) => entry.summary.id === url.searchParams.get("id"),
      )!;
      if (state.failDelete) {
        file.summary.status = "delete_failed";
        await route.fulfill({
          status: 502,
          json: { error: "storage_unavailable" },
        });
        return;
      }
      if (file.summary.status === "pending") {
        await route.fulfill({ status: 409, json: { error: "wrong_status" } });
        return;
      }
      state.files = state.files.filter((entry) => entry !== file);
      await route.fulfill({
        json: { fileId: file.summary.id, status: "deleted" },
      });
    } else if (state.failList)
      await route.fulfill({ status: 404, json: { error: "not_found" } });
    else
      await route.fulfill({
        json: { files: state.files.map((entry) => entry.summary) },
      });
  });
  await page.route("https://objects.omnistore.test/**", async (route) => {
    expect(route.request().headers().authorization).toBeUndefined();
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "PUT, GET, OPTIONS",
      "access-control-allow-headers": "*",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ headers });
      return;
    }
    const file = state.files.find(
      (entry) =>
        entry.summary.id === new URL(route.request().url()).pathname.slice(1),
    )!;
    if (route.request().method() === "PUT") {
      if (state.holdPut)
        await new Promise<void>((resolve) => {
          state.releasePut = resolve;
        });
      if (state.failPut) {
        await route.fulfill({ status: 503, headers });
        return;
      }
      file.bytes = route.request().postDataBuffer()!;
      await route.fulfill({ headers }).catch(() => undefined);
    } else {
      if (state.holdGet)
        await new Promise<void>((resolve) => {
          state.releaseGet = resolve;
        });
      const body = Buffer.from(file.bytes);
      if (state.corruptGet) body[0] ^= 1;
      await route.fulfill({ body, headers }).catch(() => undefined);
    }
  });
  return state;
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Account password").fill("disposable account password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function unlock(page: Page) {
  await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Personal vault", exact: true }),
  ).toBeVisible();
}
async function chooseUpload(page: Page, name = "private notes.txt") {
  await page.getByRole("button", { name: "Upload file", exact: true }).click();
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from("private original contents\n"),
  });
  await page
    .getByRole("button", { name: "Encrypt & upload", exact: true })
    .click();
}

test("create, encrypt, upload, download, lock, unlock and request permanent deletion", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await fixture(page);
  await signIn(page);
  await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
  await page.getByLabel("Confirm passphrase").fill(passphrase);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create vault", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Personal vault", exact: true }),
  ).toBeVisible();
  await chooseUpload(page);
  const row = page.getByRole("row").filter({ hasText: "private notes.txt" });
  await expect(row).toBeVisible();
  expect(state.confirmations).toBe(1);
  expect(state.files[0].bytes.toString()).not.toContain(
    "private original contents",
  );
  expect(state.files[0].summary.encryptedName).not.toContain(
    "private notes.txt",
  );
  await page
    .getByRole("button", { name: "Details for private notes.txt", exact: true })
    .click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("private notes.txt");
  expect(await readFile((await download.path())!, "utf8")).toBe(
    "private original contents\n",
  );
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Lock vault", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your vault is locked" }),
  ).toBeVisible();
  await expect(
    page.getByText("private notes.txt", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Vault passphrase", { exact: true })
    .fill("incorrect passphrase");
  await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not unlock");
  await unlock(page);
  await page
    .getByRole("button", { name: "Details for private notes.txt", exact: true })
    .click();
  await page.getByRole("button", { name: "Delete file", exact: true }).click();
  expect(state.files[0].summary.status).toBe("available");
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Personal vault", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Details for private notes.txt",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.locator(".vault-summary")).toContainText("0 files");
  expect(state.files).toHaveLength(0);
  const browserStorage = await page.evaluate(() =>
    JSON.stringify({ ...localStorage, ...sessionStorage }),
  );
  expect(browserStorage).not.toContain(passphrase);
  expect(browserStorage).not.toContain(token);
  expect(errors).toEqual([]);
});

test("account creation explains email confirmation before vault setup", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: "New here? Create an account" })
    .click();
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Account password").fill("disposable account password");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Check your email to confirm",
  );
  await expect(
    page.getByRole("heading", { name: "Welcome to your vault" }),
  ).toBeVisible();
  await expect(page.getByLabel("Account password")).toHaveValue("");
});

test("missing file service shows an honest error and can recover on retry", async ({
  page,
}) => {
  const state = await fixture(page, true);
  state.failList = true;
  await signIn(page);
  await unlock(page);
  await expect(page.getByRole("alert")).toContainText(
    "file list service is not available",
  );
  await expect(page.getByRole("row")).toHaveCount(0);
  state.failList = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Project proposal.pdf" }),
  ).toBeVisible();
  state.unauthorized = true;
  await page
    .getByRole("button", { name: "Refresh files", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Welcome to your vault" }),
  ).toBeVisible();
  await expect(
    page.getByText("Project proposal.pdf", { exact: true }),
  ).toHaveCount(0);
});

test("failed storage PUT leaves an incomplete record, never a success", async ({
  page,
}) => {
  const state = await fixture(page, true);
  state.failPut = true;
  await signIn(page);
  await unlock(page);
  await chooseUpload(page, "failed upload.txt");
  await expect(page.getByRole("alert")).toContainText(
    "storage transfer failed",
  );
  expect(state.confirmations).toBe(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", { name: "Refresh files", exact: true })
    .click();
  await expect(
    page.getByRole("row").filter({ hasText: "failed upload.txt" }),
  ).toContainText("Upload incomplete");
  await page
    .getByRole("button", { name: "Details for failed upload.txt", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Download", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Delete file", exact: true }),
  ).toBeDisabled();
});

test("failed deletion keeps the file visible and supports retry", async ({
  page,
}) => {
  const state = await fixture(page, true);
  state.failDelete = true;
  await signIn(page);
  await unlock(page);
  await page
    .getByRole("button", {
      name: "Details for Project proposal.pdf",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Delete file", exact: true }).click();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Any files not deleted remain",
  );
  await page.getByRole("button", { name: "Cleanup", exact: false }).click();
  await expect(
    page.getByRole("button", {
      name: "Details for Project proposal.pdf",
      exact: true,
    }),
  ).toBeVisible();
  state.failDelete = false;
  await page
    .getByRole("button", {
      name: "Details for Project proposal.pdf",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Delete file", exact: true }).click();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Details for Project proposal.pdf",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(state.files).toHaveLength(2);
});

test("mobile filters, grid and reduced-motion navigation retain the approved layout", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fixture(page, true);
  await signIn(page);
  await unlock(page);
  await expect(
    page.getByRole("button", {
      name: "Details for Website assets.zip",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Expiring soon", exact: false })
    .click();
  await expect(
    page.getByRole("heading", { name: "Expiring soon", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Details for Website assets.zip",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "My files", exact: false }).click();
  await page.getByRole("button", { name: "Grid view", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search files" }).fill("moodboard");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("vault-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "List view", exact: true }).click();
  await page.screenshot({
    path: testInfo.outputPath("vault-desktop.png"),
    fullPage: true,
  });
});

test("auto-lock cancels an upload in progress and never confirms it", async ({
  page,
}) => {
  const state = await fixture(page, true);
  await signIn(page);
  await unlock(page);
  await page.clock.install();
  state.holdPut = true;
  await chooseUpload(page, "cancelled upload.txt");
  await expect(page.getByRole("status")).toContainText(
    "Uploading encrypted file",
  );
  await page.clock.fastForward(15 * 60_000 + 1000);
  await expect(
    page.getByRole("heading", { name: "Your vault is locked" }),
  ).toBeVisible();
  state.releasePut();
  expect(state.confirmations).toBe(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("export all and selected files produces readable ZIPs containing verified originals", async ({
  page,
}, testInfo) => {
  const state = await fixture(page, true);
  await signIn(page);
  await unlock(page);
  await page.getByRole("button", { name: "Export files", exact: true }).click();
  await expect(page.getByText("not encrypted", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Download ZIP", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("checkbox", {
      name: "I understand that the exported ZIP contains unencrypted files.",
    })
    .check();
  const allDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download ZIP", exact: true }).click();
  const all = await allDownload;
  const contents = unzipSync(
    new Uint8Array(await readFile((await all.path())!)),
  );
  expect(Object.keys(contents).sort()).toEqual([
    "Project proposal.pdf",
    "Website assets.zip",
    "Workspace moodboard.png",
  ]);
  expect(contents["Project proposal.pdf"]).toEqual(new Uint8Array(1500));
  expect(contents["Workspace moodboard.png"]).toEqual(new Uint8Array(3000));
  expect(contents["Website assets.zip"]).toEqual(new Uint8Array(4500));
  expect(state.files).toHaveLength(3);
  await page
    .getByRole("checkbox", { name: "Select Project proposal.pdf", exact: true })
    .check();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Export selected", exact: true })
    .click();
  await expect(
    page.getByRole("radio", { name: /Selected available files/ }),
  ).toBeChecked();
  expect(
    await page
      .getByRole("dialog")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("export-mobile.png"),
    fullPage: true,
  });
  await page
    .getByRole("checkbox", {
      name: "I understand that the exported ZIP contains unencrypted files.",
    })
    .check();
  const selectedDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download ZIP", exact: true }).click();
  const selected = await selectedDownload;
  expect(
    Object.keys(
      unzipSync(new Uint8Array(await readFile((await selected.path())!))),
    ),
  ).toEqual(["Project proposal.pdf"]);
});

test("corrupted export saves no archive and can be retried", async ({
  page,
}) => {
  const state = await fixture(page, true);
  state.corruptGet = true;
  const downloads: string[] = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  await signIn(page);
  await unlock(page);
  await page.getByRole("button", { name: "Export files", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "I understand that the exported ZIP contains unencrypted files.",
    })
    .check();
  await page.getByRole("button", { name: "Download ZIP", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("No archive was saved");
  expect(downloads).toHaveLength(0);
  state.corruptGet = false;
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download ZIP", exact: true }).click();
  await event;
  expect(downloads).toHaveLength(1);
});

test("auto-lock cancels export without saving an archive", async ({ page }) => {
  const state = await fixture(page, true);
  state.holdGet = true;
  const downloads: string[] = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  await signIn(page);
  await unlock(page);
  await page.clock.install();
  await page.getByRole("button", { name: "Export files", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "I understand that the exported ZIP contains unencrypted files.",
    })
    .check();
  await page.getByRole("button", { name: "Download ZIP", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("0 of 3 files verified");
  await page.clock.fastForward(15 * 60_000 + 1000);
  await expect(
    page.getByRole("heading", { name: "Your vault is locked" }),
  ).toBeVisible();
  state.releaseGet();
  expect(downloads).toHaveLength(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
