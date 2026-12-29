/** Draws rows of characters as pixels, looking each one up in `colors`. '.' is transparent. */
export function drawPixels(
  ctx: CanvasRenderingContext2D,
  colors: Record<string, string>,
  rows: string[],
  left = 0,
  top = 0,
): void {
  rows.forEach((row, y) =>
    [...row].forEach((char, x) => {
      if (char === '.') return;
      ctx.fillStyle = colors[char];
      ctx.fillRect(left + x, top + y, 1, 1);
    }),
  );
}
