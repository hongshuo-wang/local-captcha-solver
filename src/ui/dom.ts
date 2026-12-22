/** Lookup helpers shared by the extension pages, so a missing element fails loudly and identically. */

/** Parse author-written markup into a fragment. Interpolated values are bound copy or fields already passed through `escapeHtml`. */
export function markupFragment(markup: string): DocumentFragment {
  return document.createRange().createContextualFragment(markup);
}

export function required<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (element === null) throw new Error(`View is missing ${selector}`);
  return element;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}
