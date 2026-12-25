export function openParentToggles(element: Element) {
  const closed: Element[] = [];
  let content = element.closest('[data-type="detailsContent"]');
  while (content) {
    const toggle = content.closest('[data-type="details"]');
    if (toggle && !toggle.hasAttribute("open")) closed.unshift(toggle);
    content = toggle?.parentElement?.closest('[data-type="detailsContent"]');
  }
  // the button also works in read-only mode, where the attribute is not stored
  closed.forEach((toggle) =>
    toggle
      .querySelector<HTMLButtonElement>(':scope > [data-type="detailsButton"]')
      ?.click(),
  );
}
