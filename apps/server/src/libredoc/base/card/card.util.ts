// LibreDoc (AGPL-3.0).
import { cleanText } from '../base.util';

export const MAX_COMMENT_CHARS = 4000;
export const MAX_COMMENTS_PER_ROW = 500;
export const MAX_COMMENTS_PER_PAGE = 20_000;
export const MAX_CHECKLISTS_PER_PAGE = 5_000;
export const MAX_FILES_PER_PAGE = 2_000;

export function cleanComment(raw: unknown): string {
  return typeof raw === 'string' ? cleanText(raw, MAX_COMMENT_CHARS).trim() : '';
}

export const MAX_FILES_PER_ROW = 50;

export const MAX_CHECKLISTS_PER_ROW = 20;
export const MAX_CHECKLIST_ITEMS = 100;
export const MAX_ITEM_CHARS = 300;
export const MAX_CHECKLIST_TITLE = 200;

export type ChecklistItem = { id: string; text: string; done: boolean };

export function cleanChecklistTitle(raw: unknown, fallback = ''): string {
  const t = typeof raw === 'string' ? cleanText(raw, MAX_CHECKLIST_TITLE).replace(/\s+/g, ' ').trim() : '';
  return t || fallback;
}

export function cleanItemText(raw: unknown): string {
  return typeof raw === 'string' ? cleanText(raw, MAX_ITEM_CHARS).replace(/\s+/g, ' ').trim() : '';
}

export function readItems(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ChecklistItem[] = [];
  for (const it of raw) {
    if (out.length >= MAX_CHECKLIST_ITEMS) break;
    if (!it || typeof it !== 'object') continue;
    const { id, text, done } = it as Record<string, unknown>;
    if (typeof id !== 'string' || typeof text !== 'string') continue;
    out.push({ id: id.slice(0, 40), text: cleanItemText(text), done: done === true });
  }
  return out;
}

export type ChecklistChange = {
  title?: string;
  addItem?: { text: string };
  updateItem?: { id: string; text?: string; done?: boolean };
  deleteItemId?: string;
};

export function applyChecklistChange(
  items: ChecklistItem[],
  change: ChecklistChange,
  newId: () => string,
): { items: ChecklistItem[]; error?: string } {
  let next = items.slice();
  if (change.addItem) {
    const text = cleanItemText(change.addItem.text);
    if (!text) return { items, error: 'The item is empty' };
    if (next.length >= MAX_CHECKLIST_ITEMS) return { items, error: 'Too many items in this checklist' };
    next.push({ id: newId(), text, done: false });
  }
  if (change.updateItem) {
    const target = next.find((i) => i.id === change.updateItem!.id);
    if (!target) return { items, error: 'Item not found' };
    if (change.updateItem.text !== undefined) {
      const text = cleanItemText(change.updateItem.text);
      if (!text) return { items, error: 'The item is empty' };
      target.text = text;
    }
    if (change.updateItem.done !== undefined) target.done = change.updateItem.done === true;
  }
  if (change.deleteItemId !== undefined) {
    const before = next.length;
    next = next.filter((i) => i.id !== change.deleteItemId);
    if (next.length === before) return { items, error: 'Item not found' };
  }
  return { items: next };
}

export function checklistProgress(items: ChecklistItem[]) {
  return { total: items.length, done: items.filter((i) => i.done).length };
}
