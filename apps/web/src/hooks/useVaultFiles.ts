import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorMessage, type VaultApi } from "../lib/api";
import { decryptName } from "../lib/crypto";
import { getFileKind, type VaultFile } from "../lib/files";
import type { CostSummary } from "shared";

export function useVaultFiles(api: VaultApi, key: CryptoKey) {
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [costSummary, setCostSummary] = useState<CostSummary | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const result = await api.listFiles(controller.signal);
      const decoded = await Promise.all(
        result.files.map(async (file): Promise<VaultFile> => {
          let name = "Unreadable filename";
          let nameUnreadable = false;
          try {
            name = await decryptName(file.encryptedName, key);
          } catch {
            nameUnreadable = true;
          }
          return {
            ...file,
            name,
            nameUnreadable,
            kind: getFileKind(name),
            addedAt: Date.parse(file.createdAt),
          };
        }),
      );
      if (!controller.signal.aborted) {
        setFiles(decoded);
        setCostSummary(result.costSummary);
      }
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "The file list service is not available yet. Try refreshing once it is connected."
            : errorMessage(failure),
        );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [api, key]);
  useEffect(() => {
    void reload();
    return () => request.current?.abort();
  }, [reload]);
  function markDeleting(id: string) {
    // An earlier list response must not undo a confirmed deletion request.
    request.current?.abort();
    setLoading(false);
    setFiles((current) =>
      current.map((file) =>
        file.id === id ? { ...file, status: "deleting" } : file,
      ),
    );
  }
  return { files, costSummary, markDeleting, loading, error, reload };
}
