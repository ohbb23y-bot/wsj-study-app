export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function group(tag, className, ...children) {
  const node = element(tag, null, className);
  node.append(...children.filter(Boolean));
  return node;
}

export function button(label, action, className) {
  const node = element("button", label, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

export function muted(text) {
  return element("p", text, "muted");
}
