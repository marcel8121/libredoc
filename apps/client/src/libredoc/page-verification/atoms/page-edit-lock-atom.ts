// LibreDoc (AGPL-3.0).
import { atom } from "jotai";

const initialPageId: string = null;

export const unlockedVerifiedPageIdAtom = atom<string>(initialPageId);
