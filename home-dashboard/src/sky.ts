const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  x = clamp(x);
  return x * x * (3 - 2 * x);
};
const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const colors = (s: string) =>
  s.split(" ").map((h) => h.match(/../g)!.map((x) => parseInt(x, 16)));
const keys = [
  "top",
  "middle",
  "edge",
  "glow",
  "far",
  "ridge",
  "hills",
  "valley",
  "near",
  "base",
  "end",
];
const night = colors(
  "09142e 15274d 384369 50659b 303b60 263459 202e50 1e2c4a 162440 101d37 101a30",
);
const firstLight = colors(
  "25365e 665e91 db9a9f ffb586 826f98 655e86 4e5481 394871 26385c 1d2f52 172744",
);
const dawn = colors(
  "465f8b be8598 ffcc9c ffd596 a7889b 83789b 606b90 4b5e82 34496c 243958 192d49",
);
const daylight = colors(
  "245386 578db7 b0d4e2 e4f7ff 82a9c3 6892b1 547da1 3f6586 2e5173 25415f 1a304e",
);
const sunset = colors(
  "36456d 916f8b f4a086 ffd499 937197 77688f 52577e 37496e 2c3e5e 1e2e4d 172741",
);
const evening = colors(
  "1d2751 564981 b47492 ff9c78 795581 624c77 4c456e 363c62 2c3556 1d2949 152440",
);
export function paint(
  landscape: HTMLElement,
  sun?: { elevation?: number; azimuth?: number; rising?: boolean },
) {
  const sky = landscape.style;
  const altitude = sun?.elevation ?? -15,
    rising = !!sun?.rising;
  const anchors: [number, number[][]][] = [
    [-12, night],
    [-5, rising ? firstLight : evening],
    [0.6, rising ? dawn : sunset],
    [12, daylight],
  ];
  const j = altitude < -5 ? 0 : altitude < 0.6 ? 1 : 2;
  const [lo, A] = anchors[j],
    [hi, B] = anchors[j + 1],
    f = smooth((altitude - lo) / (hi - lo));
  keys.forEach((k, i) =>
    sky.setProperty(
      "--" + k,
      "rgb(" +
        A[i].map((v, c) => mix(v, B[i][c], f).toFixed(2)).join(",") +
        ")",
    ),
  );
  const fraction = clamp(((sun?.azimuth ?? 180) - 70) / 220);
  const peak = Math.sin(Math.PI * fraction);
  const lift = clamp(1 - Math.exp(-Math.max(0, altitude + 0.833) / 11));
  sky.setProperty("--x", 16 + 68 * fraction + "%");
  sky.setProperty(
    "--y",
    152 - 113 * lift + Math.max(0, -0.833 - altitude) * 5 + "px",
  );
  sky.setProperty("--stars", String(1 - smooth((altitude + 12) / 9)));
  sky.setProperty(
    "--shine",
    String((0.8 - 0.39 * peak) * smooth((altitude + 12) / 10)),
  );
  sky.setProperty("--sun", String(smooth((altitude + 2.5) / 2.5)));

  landscape.classList.toggle("no-stars", altitude >= -3);
  landscape.classList.toggle("no-sun", altitude <= -2.5);
}
