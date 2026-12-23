// Small helpers for finding and building parts of the page.
export const $ = (selector, root = document) => root.querySelector(selector);

// Text always goes in as plain text.
export function make(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}
