export function navigate(path: string) {
  const target = path.startsWith('#') ? path : `#${path}`;
  if (window.location.hash === target) return;
  window.location.hash = target;
}

export function currentPath(): string {
  const raw = window.location.hash.replace(/^#/, '');
  return raw || '/today';
}

export function scrollTop() {
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}
