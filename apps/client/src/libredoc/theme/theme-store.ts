import { useSyncExternalStore } from "react";
import { normalizeHex } from "@/libredoc/colors/color-utils";
import { DEFAULT_THEME, getThemePreset } from "./themes";

export interface ThemeChoice {
  preset: string;
  accent: string;
}

const STORAGE_KEY = "libredoc-theme";
const listeners = new Set<() => void>();

function read(): ThemeChoice {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        preset: getThemePreset(parsed?.preset).id,
        accent: normalizeHex(parsed?.accent) ?? "",
      };
    }
  } catch {
  }
  return { preset: DEFAULT_THEME, accent: "" };
}

let current = read();

export function getThemeChoice(): ThemeChoice {
  return current;
}

export function setThemeChoice(next: Partial<ThemeChoice>) {
  const merged: ThemeChoice = {
    preset: getThemePreset(next.preset ?? current.preset).id,
    accent:
      next.accent !== undefined
        ? (normalizeHex(next.accent) ?? "")
        : current.accent,
  };
  if (merged.preset === current.preset && merged.accent === current.accent) {
    return;
  }
  current = merged;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, getThemeChoice);
}
