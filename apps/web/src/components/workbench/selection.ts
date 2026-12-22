export function toggleVisible(selected: string[], visible: string[]) {
  const current = new Set(selected);
  const remove = visible.every(key => current.has(key));
  for (const key of visible) {
    if (remove) current.delete(key);
    else current.add(key);
  }
  return [...current];
}
