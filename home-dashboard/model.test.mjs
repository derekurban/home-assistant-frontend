import test from "node:test";
import assert from "node:assert/strict";
import {
  discover,
  reading,
  level,
  numberValue,
  moisture,
  route,
  buckets,
  windowValues,
  scale,
} from "./src/model.ts";
test("history buckets hold the last value and leave gaps before data starts", () => {
  // Samples at t=25 (10) and t=75 (30) over [0, 100] in 4 buckets of 25.
  const b = buckets(
    [
      [75, 30],
      [25, 10],
    ],
    0,
    100,
    4,
  );
  assert.deepEqual(
    b.map(([, v]) => v),
    [null, 10, 10, 30],
  );
  // A value carried in from before the window fills the first bucket; unavailable makes a gap.
  const c = buckets(
    [
      [-5, 4],
      [50, null],
    ],
    0,
    100,
    2,
  );
  assert.deepEqual(
    c.map(([, v]) => v),
    [4, null],
  );
  assert.deepEqual(
    windowValues(
      [
        [-5, 4],
        [10, 6],
        [200, 9],
      ],
      0,
      100,
    ),
    [4, 6],
  );
});
test("percent charts start at zero, temperature hugs its range", () => {
  assert.deepEqual(scale([2, 22], "%"), [0, 30]);
  assert.deepEqual(scale([3, 4], "%"), [0, 20]);
  assert.deepEqual(scale([90, 99], "%"), [0, 100]);
  assert.deepEqual(scale([47, 56], "°C"), [40, 65]);
  assert.deepEqual(scale([], "%"), [0, 100]);
});
test("stable status wins when a sleeping probe reports a blank sample", () => {
  const s = {
    "sensor.fern_status": { state: "Almost Dry" },
    "sensor.fern_soil_moisture": { state: "" },
    "sensor.fern_battery": { state: "81.99999" },
    "sensor.fern_wifi_signal": { state: "unavailable" },
    "sensor.other_soil_moisture": { state: "12" },
  };
  const plants = discover(s, [{ key: "fern", name: "Boston fern" }]);
  assert.equal(plants.length, 1);
  assert.equal(discover(s)[0].name, "Fern");
  const p = reading(s, plants[0]);
  assert.equal(p.kind, "soon");
  assert.equal(p.battery, 82);
  assert.equal(p.signal, null);
  assert.equal(moisture("Normal Moisture"), "leaf");
  assert.equal(moisture("Dry"), "dry");
  assert.equal(moisture("unknown"), "empty");
});
test("missing metrics never look healthy, thresholds inclusive", () => {
  assert.equal(numberValue(" "), null);
  assert.equal(numberValue("unavailable"), null);
  assert.deepEqual(
    [null, 0, 69.9, 70, 80].map((v) => level(v, 70, 80)),
    ["missing", "normal", "normal", "warning", "critical"],
  );
});
test("routes allow plant deep links and default to home", () => {
  assert.equal(route("/plants/fern").selected, "fern");
  assert.equal(route("/other").page, "home");
  assert.equal(route("/pi").page, "pi");
});
