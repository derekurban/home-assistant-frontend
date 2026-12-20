import {
  LitElement,
  html,
  nothing,
  svg,
  unsafeCSS,
  type PropertyValues,
} from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { repeat } from "lit/directives/repeat.js";
import { fireEvent } from "../../src/common/dom/fire_event";
import {
  buckets,
  discover,
  level,
  metrics,
  numberValue,
  power,
  priority,
  ranges,
  reading,
  route,
  scale,
  watering,
  windowValues,
  type Plant,
  type RangeKey,
  type Sample,
  type States,
} from "./model";
import { H, W, paths, xOf, yOf, type Plot } from "./chart";
import { paint } from "./sky";
import strings from "./translations/en.json";
import icons from "./art/icons.json";
import sky from "./art/sky.html";
import dry from "./art/dry.svg";
import soon from "./art/soon.svg";
import leaf from "./art/leaf.svg";
import css from "./panel.css";
import skyCss from "./sky.css";

declare global {
  interface HASSDomEvents {
    "hass-toggle-menu": undefined | { open?: boolean };
    "hass-more-info": { entityId: string };
  }
}
type Hass = {
  states: States;
  connected: boolean;
  language?: string;
  localize?: (key: string) => string;
  user?: { is_admin: boolean };
  entities?: Record<string, { area_id?: string; device_id?: string }>;
  devices?: Record<string, { area_id?: string }>;
  areas?: Record<string, { name: string }>;
  panels?: Record<string, unknown>;
  userData?: { default_panel?: string };
  config?: { location_name?: string };
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
};
type Reading = ReturnType<typeof reading>;
type Icon = keyof typeof icons;
const art = { leaf, soon, dry, empty: icons.plants };
// Only static local artwork is passed to unsafeHTML. All live data goes through Lit.
const icon = (name: Icon) => unsafeHTML(icons[name]);
const tabs = ["home", "plants", "pi", "more"] as const;
const catalogs: Record<string, typeof strings> = { en: strings };
const skyTemplate = unsafeHTML(sky);
type Metric = (typeof metrics)[number];
type Plots = {
  range: RangeKey;
  at: number;
  failed?: boolean;
  data: Record<string, Plot>;
};
const metricId = (m: Metric) => "sensor.system_monitor_" + m[0];
const rangeKey = "home-dashboard:chart-range";
const storedRange = () => {
  try {
    return localStorage.getItem(rangeKey);
  } catch {
    return null;
  }
};
// Thresholds in model.ts are Celsius; convert them if the sensor reports Fahrenheit.
const inUnit = (celsius: number, unit: string) =>
  unit === "°F" ? (celsius * 9) / 5 + 32 : celsius;
const round = (v: number) =>
  Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
class HomeDashboard extends LitElement {
  static styles = [unsafeCSS(skyCss), unsafeCSS(css)];
  static properties = {
    hass: { attribute: false },
    route: { attribute: false },
    panel: { attribute: false },
    attention: { state: true },
    saveState: { state: true },
    range: { state: true },
    plots: { state: true },
    hover: { state: true },
  };
  hass?: Hass;
  route?: { path: string };
  panel?: { url_path: string; config?: { plants?: Plant[] } };
  private attention = false;
  private saveState?: "saved" | "error";
  // The chosen chart range is remembered per device.
  private range: RangeKey =
    ranges.find(([k]) => k === storedRange())?.[0] ?? "6h";
  private plots?: Plots;
  private pending?: RangeKey;
  private hover?: { id: string; i: number };
  private clock?: number;
  private sky = createRef<HTMLDivElement>();
  private scroller = createRef<HTMLElement>();
  private get t() {
    return catalogs[this.hass?.language?.split("-")[0] ?? "en"] ?? strings;
  }
  private get base() {
    return "/" + (this.panel?.url_path ?? "dashboard");
  }
  private get path() {
    return this.route?.path ?? "";
  }
  private refresh = () => {
    if (!document.hidden) this.requestUpdate();
  };
  connectedCallback() {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this.refresh);
    this.clock = window.setInterval(this.refresh, 30000);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this.refresh);
    clearInterval(this.clock);
  }
  protected updated(changed: PropertyValues<this>) {
    const root = this.sky.value;
    if (root) paint(root, this.hass?.states["sun.sun"]?.attributes);
    if (changed.has("route") && changed.get("route")?.path !== this.path)
      this.scroller.value?.scrollTo(0, 0);
    // History loads only while the Pi page is open, and refreshes every two minutes.
    const p = this.plots;
    if (
      this.hass &&
      route(this.path).page === "pi" &&
      this.pending !== this.range &&
      (!p || p.range !== this.range || Date.now() - p.at > 120000)
    )
      this.loadPlots(this.hass, this.range);
  }
  private async loadPlots(h: Hass, range: RangeKey) {
    this.pending = range;
    const hours = ranges.find(([k]) => k === range)![1];
    const end = Date.now(),
      start = end - hours * 3600000;
    const ids = metrics.map(metricId);
    const window = {
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
    };
    const data: Record<string, Plot> = {};
    let failed = false;
    try {
      const samples: Record<string, Sample[]> = {};
      const extremes: Record<string, number[]> = {};
      if (hours > 24) {
        // Long ranges use the recorder's hourly statistics (mean, min, max).
        type Row = {
          start: number | string;
          mean?: number | null;
          min?: number | null;
          max?: number | null;
        };
        const res = await h.callWS<Record<string, Row[]>>({
          type: "recorder/statistics_during_period",
          ...window,
          statistic_ids: ids,
          period: "hour",
          types: ["mean", "min", "max"],
        });
        for (const id of ids) {
          const rows = res[id] ?? [];
          samples[id] = rows.map((r) => [
            typeof r.start === "number" ? r.start : Date.parse(r.start),
            r.mean ?? null,
          ]);
          extremes[id] = rows
            .flatMap((r) => [r.min, r.max])
            .filter((v): v is number => typeof v === "number");
        }
      } else {
        type Row = { s: string; lu?: number; lc?: number };
        const res = await h.callWS<Record<string, Row[]>>({
          type: "history/history_during_period",
          ...window,
          entity_ids: ids,
          minimal_response: true,
          no_attributes: true,
          significant_changes_only: false,
        });
        for (const id of ids) {
          samples[id] = (res[id] ?? []).map((r) => [
            (r.lu ?? r.lc ?? NaN) * 1000,
            numberValue(r.s),
          ]);
          extremes[id] = windowValues(samples[id], start, end);
        }
      }
      for (const m of metrics) {
        const id = metricId(m);
        const points = buckets(samples[id], start, end, 96);
        const known = points
          .map(([, v]) => v)
          .filter((v): v is number => v !== null);
        const unit = h.states[id]?.attributes?.unit_of_measurement || m[3];
        const [lo, hi] = scale([...known, ...extremes[id]], unit);
        const base = {
          points,
          start,
          end,
          lo,
          hi,
          low: extremes[id].length ? Math.min(...extremes[id]) : null,
          peak: extremes[id].length ? Math.max(...extremes[id]) : null,
          avg: known.length
            ? known.reduce((a, b) => a + b, 0) / known.length
            : null,
        };
        data[id] = { ...base, ...paths(base) };
      }
    } catch {
      failed = true;
    } finally {
      if (this.pending === range) this.pending = undefined;
    }
    if (this.range === range)
      this.plots = { range, at: Date.now(), failed, data };
  }
  private scrub(id: string, ev: PointerEvent) {
    const plot = this.plots?.data[id];
    if (!plot) return;
    const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (ev.clientX - box.left) / box.width));
    this.hover = { id, i: Math.round(frac * (plot.points.length - 1)) };
  }
  private when(t: number) {
    const fmt = new Intl.DateTimeFormat(this.hass?.language || "en", {
      ...(this.range === "7d" ? { weekday: "short" } : {}),
      hour: "numeric",
      minute: "2-digit",
    });
    return fmt.format(t);
  }
  private chartCard(h: Hass, m: Metric) {
    const [, symbol, label, fallbackUnit, warn, crit] = m;
    const id = metricId(m),
      t = this.t;
    const state = h.states[id];
    const unit = state?.attributes?.unit_of_measurement || fallbackUnit;
    const value = numberValue(state?.state);
    const celsius =
      value !== null && unit === "°F" ? ((value - 32) * 5) / 9 : value;
    const fmt = (v: number | null) => (v === null ? "—" : round(v) + unit);
    const ready = this.plots?.range === this.range ? this.plots : undefined;
    const plot = ready?.data[id];
    const hovered =
      plot && this.hover?.id === id ? plot.points[this.hover.i] : undefined;
    const lines = [
      ["warn", inUnit(warn, unit)],
      ["crit", inUnit(crit, unit)],
    ] as const;
    const hours = ranges.find(([k]) => k === this.range)![1];
    const ago = new Intl.RelativeTimeFormat(h.language || "en", {
      numeric: "always",
    }).format(hours > 24 ? -hours / 24 : -hours, hours > 24 ? "day" : "hour");
    return html`<section class="tile chart ${level(celsius, warn, crit)}">
      <button
        class="chart-head"
        ?disabled=${!state}
        @click=${() => this.open(id)}
      >
        ${icon(symbol)}<span>${t[label]}</span><b>${fmt(value)}</b>${icon(
          "next",
        )}
      </button>
      <div
        class="plot"
        @pointermove=${(e: PointerEvent) => this.scrub(id, e)}
        @pointerdown=${(e: PointerEvent) => this.scrub(id, e)}
        @pointerleave=${() => (this.hover = undefined)}
      >
        ${plot && plot.line
          ? html`<svg
                viewBox="0 0 ${W} ${H}"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="fill-${m[0]}" x1="0" x2="0" y1="0" y2="1">
                    <stop
                      offset="0"
                      stop-color="currentColor"
                      stop-opacity=".34"
                    />
                    <stop
                      offset="1"
                      stop-color="currentColor"
                      stop-opacity="0"
                    />
                  </linearGradient>
                </defs>
                ${lines.map(([cls, v]) =>
                  v > plot.lo && v < plot.hi
                    ? svg`<line class=${cls} x1="0" x2=${W} y1=${yOf(plot, v)} y2=${yOf(plot, v)} vector-effect="non-scaling-stroke" />`
                    : nothing,
                )}
                <path d=${plot.area} fill="url(#fill-${m[0]})" />
                <path
                  class="line"
                  d=${plot.line}
                  vector-effect="non-scaling-stroke"
                />
              </svg>
              <span class="axis top">${plot.hi}${unit}</span>
              <span class="axis bottom">${plot.lo}${unit}</span>
              ${hovered && hovered[1] !== null
                ? html`<i
                    class="cursor"
                    style="left:${(xOf(plot, hovered[0]) / W) * 100}%"
                    ><b style="top:${(yOf(plot, hovered[1]) / H) * 100}%"></b
                  ></i>`
                : nothing}`
          : html`<span class="placeholder"
              >${!ready
                ? t.loadingHistory
                : ready.failed
                  ? t.historyError
                  : t.noHistory}</span
            >`}
      </div>
      <div class="chart-foot">
        ${hovered
          ? html`<span>${this.when(hovered[0])}</span><b>${fmt(hovered[1])}</b>`
          : html`<span>${ago}</span
              ><span
                >${t.low} <b>${fmt(plot?.low ?? null)}</b> · ${t.avg}
                <b>${fmt(plot?.avg ?? null)}</b> · ${t.peak}
                <b>${fmt(plot?.peak ?? null)}</b></span
              >`}
      </div>
    </section>`;
  }
  private piPage(h: Hass) {
    const t = this.t;
    const supply = h.states[power]?.state;
    const num = (id: string) => numberValue(h.states[id]?.state);
    const memFree = num("sensor.system_monitor_memory_free");
    const memUnit =
      h.states["sensor.system_monitor_memory_free"]?.attributes
        ?.unit_of_measurement || "MiB";
    const diskFree = num("sensor.system_monitor_disk_free_config");
    const diskUnit =
      h.states["sensor.system_monitor_disk_free_config"]?.attributes
        ?.unit_of_measurement || "GiB";
    const swap = num("sensor.system_monitor_swap_usage");
    const pendingUpdates = Object.entries(h.states).filter(
      ([id, s]) => id.startsWith("update.") && s?.state === "on",
    ).length;
    return html`<div class="filters ranges" role="group" aria-label=${t.range}>
        ${ranges.map(
          ([key]) =>
            html`<button
              aria-pressed=${this.range === key}
              @click=${() => {
                this.range = key;
                this.hover = undefined;
                try {
                  localStorage.setItem(rangeKey, key);
                } catch {
                  // Storage can be unavailable (private mode); the choice just won't persist.
                }
              }}
            >
              ${t[("range_" + key) as keyof typeof t]}
            </button>`,
        )}
      </div>
      <div class="charts">${metrics.map((m) => this.chartCard(h, m))}</div>
      <section class="stack">
        <h2>${t.system}</h2>
        ${this.row(
          "battery",
          t.power,
          power,
          supply === "on"
            ? t.lowVoltage
            : supply === "off"
              ? t.normal
              : t.unknown,
        )}
        ${this.row(
          "ram",
          t.memoryFree,
          "sensor.system_monitor_memory_free",
          memFree === null
            ? "—"
            : memUnit === "MiB" && memFree >= 1024
              ? round(memFree / 1024) + " GiB"
              : round(memFree) + " " + memUnit,
        )}
        ${this.row(
          "disk",
          t.diskFree,
          "sensor.system_monitor_disk_free_config",
          diskFree === null ? "—" : round(diskFree) + " " + diskUnit,
        )}
        ${this.row(
          "ram",
          t.swap,
          "sensor.system_monitor_swap_usage",
          swap === null ? "—" : round(swap) + "%",
        )}
        ${h.user?.is_admin
          ? html`<a class="row tile" href="/config/updates"
              >${icon("check")}${t.updates}<span>${pendingUpdates
                ? pendingUpdates + " " + t.available
                : t.upToDate}</span>${icon("next")}</a
            >`
          : nothing}
        ${h.panels?.["pi-health"]
          ? this.link("pi", t.nativePi, "/pi-health")
          : nothing}
      </section>`;
  }
  private go(path: string, replace = false) {
    const host = this.parentElement as
      | (HTMLElement & {
          navigate?: (url: string, options: { replace: boolean }) => void;
        })
      | null;
    if (host?.navigate) host.navigate(path, { replace });
    else if (replace) location.replace(path);
    else location.assign(path);
  }
  private open(id: string) {
    if (this.hass?.states[id])
      fireEvent(this, "hass-more-info", { entityId: id });
  }
  private age(time: number) {
    if (!Number.isFinite(time)) return this.t.unknown;
    const seconds = Math.max(0, (Date.now() - time) / 1000);
    if (seconds < 60) return this.t.justNow;
    const fmt = new Intl.RelativeTimeFormat(this.hass?.language || "en", {
      style: "short",
    });
    return seconds < 3600
      ? fmt.format(-Math.floor(seconds / 60), "minute")
      : seconds < 86400
        ? fmt.format(-Math.floor(seconds / 3600), "hour")
        : fmt.format(-Math.floor(seconds / 86400), "day");
  }
  private area(p: Reading) {
    const e = this.hass?.entities?.[p.base + "soil_moisture"];
    const area =
      e?.area_id ||
      (e?.device_id && this.hass?.devices?.[e.device_id]?.area_id);
    return (area && this.hass?.areas?.[area]?.name) || this.t.area;
  }
  private tiles(plants: Reading[]) {
    const t = this.t;
    if (!plants.length)
      return html`<p role="status">
        ${this.attention ? t.clear : t.noPlants}
      </p>`;
    return html`<div class="cards">
      ${repeat(
        plants,
        (p) => p.key,
        (p) =>
          html` <button
            class="tile plant"
            @click=${() => this.go(this.base + "/plants/" + p.key)}
          >
            <span class="art" aria-hidden="true"
              >${unsafeHTML(art[p.kind])}</span
            >
            <strong>${p.name}</strong><span class="area">${this.area(p)}</span>
            <span class="state ${p.kind}">${t[p.kind]}</span>
            <span class="meta"
              ><span>${icon("clock")}${this.age(p.time)}</span
              ><span aria-label=${t.battery}
                >${icon("battery")}${p.battery === null
                  ? "—"
                  : p.battery + "%"}</span
              ></span
            >
          </button>`,
      )}
    </div>`;
  }
  private stats(h: Hass) {
    return html`<div class="stats">
      ${metrics.map(([key, symbol, label, unit, warn, crit]) => {
        const id = "sensor.system_monitor_" + key;
        const state = h.states[id];
        const value = numberValue(state?.state);
        const suffix = state?.attributes?.unit_of_measurement || unit;
        const amount =
          value !== null && suffix === "°F" ? ((value - 32) * 5) / 9 : value;
        return html`<button
          class="tile metric ${level(amount, warn, crit)}"
          ?disabled=${!state}
          @click=${() => this.open(id)}
        >
          <span>${icon(symbol)}${this.t[label]}</span
          ><b>${value === null ? "—" : Math.round(value * 10) / 10 + suffix}</b>
        </button>`;
      })}
    </div>`;
  }
  private row(symbol: Icon, label: string, id: string, value: string) {
    return html`<button
      class="row tile"
      ?disabled=${!this.hass?.states[id]}
      @click=${() => this.open(id)}
    >
      ${icon(symbol)}${label}<span>${value}</span>${icon("next")}
    </button>`;
  }
  private link(symbol: Icon, label: string, path: string) {
    return html`<a class="row tile" href=${path}
      >${icon(symbol)}${label}<span></span>${icon("next")}</a
    >`;
  }
  private detail(p: Reading) {
    const t = this.t;
    return html`<div class="detail stack">
      <span class="art" aria-hidden="true">${unsafeHTML(art[p.kind])}</span>
      <p>${this.area(p)}</p>
      ${this.row("drop", t.moisture, p.base + "status", t[p.kind])}
      ${this.row(
        "clock",
        t.updated,
        p.base + "soil_moisture",
        this.age(p.time),
      )}
      ${this.row(
        "battery",
        t.battery,
        p.base + "battery",
        p.battery === null ? "—" : p.battery + "%",
      )}
      ${this.row(
        "wifi",
        t.wifi,
        p.base + "wifi_signal",
        p.signal === null ? "—" : p.signal + " dBm",
      )}
    </div>`;
  }
  private async setDefault() {
    const h = this.hass;
    if (!h) return;
    try {
      const { value } = await h.callWS<{ value: object | null }>({
        type: "frontend/get_user_data",
        key: "core",
      });
      await h.callWS({
        type: "frontend/set_user_data",
        key: "core",
        value: { ...value, default_panel: this.base.slice(1) },
      });
      this.saveState = "saved";
    } catch {
      this.saveState = "error";
    }
  }
  private more(h: Hass) {
    const t = this.t;
    return html`<section class="stack">
      <h2>${t.dashboards}</h2>
      ${this.link("home", t.classic, "/home")}
      ${this.link("clock", t.history, "/history")}
      <h2>${t.manage}</h2>
      ${h.user?.is_admin
        ? html`${this.link("both", t.devices, "/config/devices/dashboard")}
          ${this.link("reset", t.automations, "/config/automation/dashboard")}
          ${this.link("check", t.updates, "/config/updates")}
          ${this.link("more", t.settings, "/config")}`
        : nothing}
      ${this.link("home", t.profile, "/profile")}
      ${h.userData?.default_panel === this.base.slice(1) ||
      this.saveState === "saved"
        ? html`<p role="status">${t.saved}</p>`
        : html`<button class="row tile" @click=${this.setDefault}>
              ${icon("moon")}${t.default}</button
            >${this.saveState === "error"
              ? html`<p role="alert">${t.error}</p>`
              : nothing}`}
    </section>`;
  }
  private section(title: string, label: string, path: string) {
    return html`<div class="heading">
      <h2>${title}</h2>
      <button
        @click=${() => {
          this.attention = false;
          this.go(this.base + path);
        }}
      >
        ${label}${icon("next")}
      </button>
    </div>`;
  }
  protected render() {
    const h = this.hass,
      t = this.t;
    if (!h?.states) return html`<p role="status">${t.loading}</p>`;
    const { page, selected } = route(this.path);
    const all = discover(h.states, this.panel?.config?.plants)
      .map((p) => reading(h.states, p))
      .sort((a, b) => priority.indexOf(a.kind) - priority.indexOf(b.kind));
    const needs = all.filter((p) => p.kind !== "leaf");
    const current = all.find((p) => p.key === selected);
    const alerts = h.states[watering]?.state;
    const content = current
      ? this.detail(current)
      : page === "more"
        ? this.more(h)
        : page === "pi"
          ? this.piPage(h)
          : page === "plants"
            ? html` <div class="filters">
                  <button
                    aria-pressed=${!this.attention}
                    @click=${() => (this.attention = false)}
                  >
                    ${t.all} · ${all.length}
                  </button>
                  <button
                    aria-pressed=${this.attention}
                    @click=${() => (this.attention = true)}
                  >
                    ${t.attention} · ${needs.length}
                  </button>
                </div>
                ${this.tiles(this.attention ? needs : all)}
                <section class="stack">
                  ${this.row(
                    "bell",
                    t.watering,
                    watering,
                    alerts === "on"
                      ? t.on
                      : alerts === "off"
                        ? t.off
                        : t.unknown,
                  )}
                </section>`
            : html` <div class="shortcuts">
                  <a href="/home">${icon("home")}${t.overview}</a
                  ><a href="/history">${icon("clock")}${t.history}</a
                  ><a href="/logbook">${icon("both")}${t.activity}</a>
                </div>
                ${this.section(
                  t.plants,
                  all.length > 1 ? t.all + " " + all.length : t.view,
                  "/plants",
                )}
                ${this.tiles(all.slice(0, 3))}
                ${this.section(t.piHeading, t.details, "/pi")} ${this.stats(h)}`;
    return html`<div class="shell">
      <div class="backdrop" ${ref(this.sky)}>${skyTemplate}</div>
      <main ${ref(this.scroller)}>
        <div class="body">
          <header>
            <button
              class="round"
              aria-label=${h.localize?.("ui.sidebar.sidebar_toggle") ||
              t.sidebar}
              @click=${() => fireEvent(this, "hass-toggle-menu")}
            >
              ${icon("menu")}
            </button>
            <h1>
              ${current?.name ??
              (page === "home" ? h.config?.location_name || t.home : t[page])}
            </h1>
            ${current
              ? html`<button
                  class="round"
                  aria-label=${t.close}
                  @click=${() => this.go(this.base + "/plants", true)}
                >
                  ${icon("close")}
                </button>`
              : html`<button
                  class="round ${needs.length ? "alert" : ""}"
                  aria-label=${t.alerts}
                  @click=${() => {
                    this.attention = true;
                    this.go(this.base + "/plants");
                  }}
                >
                  ${icon("bell")}
                </button>`}
          </header>
          ${h.connected === false
            ? html`<p role="alert">${t.offline}</p>`
            : nothing}
          ${content}
        </div>
      </main>
      <nav aria-label=${t.nav}>
        ${tabs.map(
          (tab) =>
            html`<button
              aria-current=${tab === page ? "page" : nothing}
              @click=${() => {
                this.attention = false;
                this.go(this.base + (tab === "home" ? "" : "/" + tab));
              }}
            >
              ${icon(tab)}${tab === "home" ? t.homeTab : t[tab]}
            </button>`,
        )}
      </nav>
    </div>`;
  }
}
if (!customElements.get("home-dashboard"))
  customElements.define("home-dashboard", HomeDashboard);
