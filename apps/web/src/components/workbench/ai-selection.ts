export function availableSlug(base: string, taken: Set<string>) {
  let slug = base;
  for (let n = 2; taken.has(slug); n++) {
    slug = base.slice(0, 54).replace(/-+$/, '') + '-v' + n;
  }
  taken.add(slug);
  return slug;
}
