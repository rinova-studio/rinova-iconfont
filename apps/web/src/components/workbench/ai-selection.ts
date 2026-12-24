export function pickCandidate(selected: number[], current: number, next: number, multi: boolean) {
  if (selected.includes(next)) {
    if (current === next) return selected.filter(index => index !== next);
    return selected;
  }
  return multi ? [...selected, next] : [next];
}

export function exitCandidateMulti(
  current: number,
  count: number,
  isCurrentAdded = false,
): number[] {
  if (current < 0 || current >= count || isCurrentAdded) {
    return [];
  }
  return [current];
}

export function availableSlug(base: string, taken: Set<string>) {
  let slug = base;
  for (let n = 2; taken.has(slug); n++) {
    slug = base.slice(0, 54).replace(/-+$/, '') + '-v' + n;
  }
  taken.add(slug);
  return slug;
}
