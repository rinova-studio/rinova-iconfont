import { passwordIcons } from './icons';

export function layout(width: number, height: number) {
  const cols = Math.max(4, Math.round(width / 104));
  const size = width / cols;
  const rows = Math.ceil(height / size);
  const span = Math.min(cols, Math.ceil((Math.min(width, 400) - 2) / size));
  const tiles = Array.from({ length: cols * rows }, (_, index) => {
    const dx = (index % cols) + 0.5 - cols / 2,
      dy = Math.floor(index / cols) + 0.5 - rows / 2;
    const distance = Math.hypot(dx, dy);
    const x = width / 2 + dx * size,
      y = height / 2 + dy * size;
    return {
      dx,
      dy,
      x,
      y,
      distance,
      style: {
        width: size - 2 + 'px',
        height: size - 2 + 'px',
        translate: `${x - size / 2 + 1}px ${y - size / 2 + 1}px`,
        '--k': Math.min(62, Math.max(0, (distance - 2.5) * 11)) + '%',
      },
    };
  }).sort((a, b) => a.distance - b.distance);
  return {
    width,
    height,
    size,
    tiles,
    card: { width: span * size - 2 + 'px', left: (cols - span) % 2 ? -size / 2 + 'px' : '0px' },
  };
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
export function mask(password: string) {
  const chars = segmenter ? segmenter.segment(password) : password;
  return Array.from(
    chars as Iterable<unknown>,
    (_, i) => passwordIcons[(5 * i + 2) % passwordIcons.length],
  );
}
