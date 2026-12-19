const WAVE_SELECTOR = '.wave-surface';

let installed = false;

export function computePointerHit(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): string {
  const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
  const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
  return `${x.toFixed(1)}px ${y.toFixed(1)}px`;
}

function handlePointerEnter(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }
  const el = target.matches(WAVE_SELECTOR) ? target : null;
  if (!el) {
    return;
  }
  const pointer = event as PointerEvent;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--hit', computePointerHit(pointer.clientX, pointer.clientY, rect));
}

function handlePointerLeave(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }
  if (!target.matches(WAVE_SELECTOR)) {
    return;
  }
  target.style.removeProperty('--hit');
}

export function installPointerWaveTracker(): void {
  if (installed || typeof document === 'undefined') {
    return;
  }
  installed = true;
  document.addEventListener('pointerenter', handlePointerEnter, true);
  document.addEventListener('pointerleave', handlePointerLeave, true);
}
