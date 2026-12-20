export type State = {
  state: string;
  last_updated?: string;
  attributes?: {
    unit_of_measurement?: string;
    elevation?: number;
    azimuth?: number;
    rising?: boolean;
  };
};
export type States = Record<string, State | undefined>;
export type Plant = { key: string; name: string };
export const power = "binary_sensor.raspberry_pi_power_status";
export const watering = "automation.plant_watering_alerts";
export const metrics = [
  ["processor_use", "pi", "cpu", "%", 70, 90],
  ["memory_usage", "ram", "memory", "%", 75, 90],
  ["disk_usage_config", "disk", "disk", "%", 75, 90],
  ["processor_temperature", "thermo", "temperature", "°C", 70, 80],
] as const;
export const numberValue = (v?: string) =>
  v?.trim() && Number.isFinite(Number(v)) ? Number(v) : null;
export function level(value: number | null, warn: number, critical: number) {
  return value === null
    ? "missing"
    : value >= critical
      ? "critical"
      : value >= warn
        ? "warning"
        : "normal";
}
export const priority = ["dry", "soon", "empty", "leaf"] as const;
export function moisture(raw?: string): (typeof priority)[number] {
  switch (raw?.trim().toLowerCase()) {
    case "dry":
      return "dry";
    case "almost dry":
      return "soon";
    case "normal moisture":
    case "normal":
      return "leaf";
    default:
      return "empty";
  }
}
export function discover(states: States, configured: Plant[] = []) {
  const plants = new Map<string, Plant>();
  for (const p of configured)
    if (p.name && /^[a-z0-9_]+$/.test(p.key)) plants.set(p.key, p);
  for (const id of Object.keys(states)) {
    const key = /^sensor\.([a-z0-9_]+)_soil_moisture$/.exec(id)?.[1];
    if (!key || plants.has(key) || !states["sensor." + key + "_status"])
      continue;
    plants.set(key, {
      key,
      name: key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    });
  }
  return [...plants.values()];
}
export function reading(states: States, p: Plant) {
  const base = "sensor." + p.key + "_";
  const raw = states[base + "soil_moisture"],
    stable = states[base + "status"];
  const charge = numberValue(states[base + "battery"]?.state);
  return {
    ...p,
    base,
    kind: moisture(stable?.state ?? raw?.state),
    time: Date.parse(raw?.last_updated || stable?.last_updated || ""),
    battery:
      charge === null || charge < 0 || charge > 100 ? null : Math.round(charge),
    signal: numberValue(states[base + "wifi_signal"]?.state),
  };
}
// Chart ranges in hours. Short ranges read raw history; 7 days reads hourly statistics.
export const ranges = [
  ["1h", 1],
  ["6h", 6],
  ["24h", 24],
  ["7d", 168],
] as const;
export type RangeKey = (typeof ranges)[number][0];
export type Sample = [time: number, value: number | null];
export type Bucket = [time: number, value: number | null];
// Raw sensor history is a step function: each sample holds until the next one.
// Average it over equal time buckets; buckets with no known value stay null (gaps).
export function buckets(
  samples: Sample[],
  start: number,
  end: number,
  count = 96,
): Bucket[] {
  const pts = samples
    .filter(([t]) => Number.isFinite(t))
    .sort((a, b) => a[0] - b[0]);
  const width = (end - start) / count;
  const out: Bucket[] = [];
  let i = 0;
  let current: number | null = null;
  while (i < pts.length && pts[i][0] <= start) current = pts[i++][1];
  for (let b = 0; b < count; b++) {
    const b0 = start + b * width,
      b1 = b0 + width;
    let t = b0,
      sum = 0,
      span = 0;
    while (i < pts.length && pts[i][0] < b1) {
      if (current !== null) {
        sum += current * (pts[i][0] - t);
        span += pts[i][0] - t;
      }
      t = pts[i][0];
      current = pts[i++][1];
    }
    if (current !== null) {
      sum += current * (b1 - t);
      span += b1 - t;
    }
    out.push([b0 + width / 2, span > 0 ? sum / span : null]);
  }
  return out;
}
// Values that were in effect during [start, end]: the carried-in sample plus later ones.
export function windowValues(samples: Sample[], start: number, end: number) {
  const pts = [...samples].sort((a, b) => a[0] - b[0]);
  const before = pts.filter(([t]) => t <= start).at(-1);
  return [
    ...(before ? [before] : []),
    ...pts.filter(([t]) => t > start && t <= end),
  ]
    .map(([, v]) => v)
    .filter((v): v is number => v !== null);
}
// Percent charts auto-scale from 0 so small changes stay visible; temperature hugs its range.
export function scale(values: number[], unit: string): [number, number] {
  if (!values.length) return unit === "%" ? [0, 100] : [30, 90];
  const lo = Math.min(...values),
    hi = Math.max(...values);
  if (unit === "%")
    return [0, Math.min(100, Math.max(20, Math.ceil((hi * 1.25) / 10) * 10))];
  const bottom = Math.floor((lo - 5) / 5) * 5;
  return [bottom, Math.max(bottom + 15, Math.ceil((hi + 5) / 5) * 5)];
}
export function route(path: string) {
  const [, tab, key] = path.split("/");
  const page =
    tab === "plants" || tab === "pi" || tab === "more" ? tab : "home";
  return { page, selected: page === "plants" ? key : undefined } as const;
}
