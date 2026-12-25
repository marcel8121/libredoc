const DRAG_EVENTS = new Set(["dragstart", "drag", "dragend", "dragenter", "dragover", "dragleave", "drop"]);

export function isCalendarEventDrag(event: Event): boolean {
  if (!DRAG_EVENTS.has(event.type)) return false;
  const target = event.target as Element | null;
  return !!target?.closest?.("[data-libredoc-base-drag]");
}
