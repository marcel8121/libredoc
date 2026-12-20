// LibreDoc (AGPL-3.0).
import { useAtom } from "jotai";
import { currentPageEditModeAtom } from "@/features/editor/atoms/editor-atoms";

export function usePageEditMode(_pageId?: string) {
  const [editMode, changeEditMode] = useAtom(currentPageEditModeAtom);
  return {
    editMode,
    changeEditMode,
    isCheckingLock: false,
    isLocked: false,
    verificationUnavailable: false,
    retryingVerification: false,
    retryVerification: () => {},
  };
}

export function usePageSyncPermission(_pageId?: string): () => boolean {
  return () => true;
}

export function usePageEditLockCheck(_pageId?: string): void {}
