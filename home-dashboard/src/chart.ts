import type { Bucket } from "./model";

export type Plot = {
  points: Bucket[];
  start: number;
  end: number;
  lo: number;
  hi: number;
  low: number | null;
  avg: number | null;
  peak: number | null;
  line: string;
  area: string;
};

// The plot is drawn in a fixed 300×100 box and stretched to the card with
// preserveAspectRatio="none"; strokes use non-scaling-stroke so they stay crisp.
export const W = 300;
export const H = 100;

export const xOf = (p: Pick<Plot, "start" | "end">, t: number) =>
  ((t - p.start) / (p.end - p.start)) * W;
export const yOf = (p: Pick<Plot, "lo" | "hi">, v: number) =>
  H - ((Math.min(p.hi, Math.max(p.lo, v)) - p.lo) / (p.hi - p.lo)) * H;

// One line/area subpath per run of known values, so gaps in history stay visible.
export function paths(p: Omit<Plot, "line" | "area">) {
  let line = "",
    area = "";
  let run: string[] = [],
    first = 0,
    last = 0;
  const flush = () => {
    if (run.length) {
      line += "M" + run.join("L");
      area += `M${first.toFixed(1)},${H}L${run.join("L")}L${last.toFixed(1)},${H}Z`;
    }
    run = [];
  };
  for (const [t, v] of p.points) {
    if (v === null) {
      flush();
      continue;
    }
    const x = xOf(p, t);
    if (!run.length) first = x;
    last = x;
    run.push(x.toFixed(1) + "," + yOf(p, v).toFixed(1));
  }
  flush();
  return { line, area };
}
