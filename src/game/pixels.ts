/** Draws rows of characters as pixels, looking each one up in `colors`. '.' is transparent. */
export function drawPixels(ctx: CanvasRenderingContext2D, colors: Record<string, string>, rows: string[]): void {
  rows.forEach((row, y) =>
    [...row].forEach((char, x) => {
      if (char === '.') return;
      ctx.fillStyle = colors[char];
      ctx.fillRect(x, y, 1, 1);
    }),
  );
}
