// Navigate's native boundary: a drive up a fictional street, turning right,
// over a generated street grid in place of Mapbox's map.
const METERS_PER_DEGREE = 111320;
const ORIGIN = { longitude: -122.44, latitude: 37.77 };
const EAST = METERS_PER_DEGREE * Math.cos((ORIGIN.latitude * Math.PI) / 180);
/** Lon/lat of a point in meters east and north of the start. */
const at = ([east, north]) => [ORIGIN.longitude + east / EAST, ORIGIN.latitude + north / METERS_PER_DEGREE];
const meters = ([longitude, latitude]) => [
  (longitude - ORIGIN.longitude) * EAST,
  (latitude - ORIGIN.latitude) * METERS_PER_DEGREE,
];
const SPEED_MPS = 5;
const BLOCK = 110;
const LEGS = [
  { name: "Alder Street", type: "depart", modifier: "", to: [0, 330], seconds: 66 },
  { name: "Juniper Boulevard", type: "turn", modifier: "right", to: [880, 330], seconds: 176 },
  { name: "Harbor Lane", type: "turn", modifier: "left", to: [880, 1320], seconds: 198 },
  { name: "Harbor Lane", type: "arrive", modifier: "", to: [880, 1320], seconds: 0 },
];
/** Meters to a Mapbox pixel at zoom 0, whose tiles are 512 pixels. */
const ZOOM_ZERO_METERS = 78271.5 * Math.cos((ORIGIN.latitude * Math.PI) / 180);

/** Where the drive is after `distance` meters, and which way it heads. */
function along(distance) {
  let from = [0, 0], bearingDeg = 0;
  for (const { to } of LEGS.slice(0, -1)) {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]], length = Math.hypot(dx, dy);
    bearingDeg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
    if (distance <= length) return { point: [from[0] + (dx * distance) / length, from[1] + (dy * distance) / length], bearingDeg };
    distance -= length;
    from = to;
  }
  return { point: from, bearingDeg };
}

function distanceToSegment([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax,
    dy = by - ay,
    length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

module.exports = (app) => ({
  isMapboxConfigured: () => true,
  hasFineLocationPermission: () => true,
  LocationTracker: class {
    constructor(callbacks) {
      this.callbacks = callbacks;
    }
    isRunning() {
      return !!this.timer;
    }
    start(intervalMs = 1000) {
      if (this.timer) return;
      const startedAt = Date.now();
      this.timer = setInterval(() => {
        const { point, bearingDeg } = along(((Date.now() - startedAt) / 1000) * SPEED_MPS);
        const [longitude, latitude] = at(point);
        this.callbacks.onLocation({
          longitude, latitude, accuracyMeters: 4, bearingDeg, speedMps: SPEED_MPS, timestampMs: Date.now(),
        });
      }, intervalMs);
    }
    stop() {
      clearInterval(this.timer);
      this.timer = null;
    }
  },
  geocodeForward: async (query) => {
    const [longitude, latitude] = at(LEGS.at(-1).to);
    return [{ name: query, placeFormatted: "Sample City", longitude, latitude, distanceMeters: 1600 }];
  },
  fetchRoute: async () => {
    let from = [0, 0];
    const steps = LEGS.map(({ name, type, modifier, to, seconds }) => {
      const step = {
        name, maneuverType: type, maneuverModifier: modifier, instruction: "", exit: null, location: at(from),
        distanceMeters: Math.hypot(to[0] - from[0], to[1] - from[1]), durationSec: seconds,
      };
      from = to;
      return step;
    });
    const total = (key) => steps.reduce((sum, step) => sum + step[key], 0);
    return {
      steps, distanceMeters: total("distanceMeters"), durationSec: total("durationSec"),
      coordinates: [[0, 0], ...LEGS.slice(0, -1).map((leg) => leg.to)].map(at),
    };
  },
  fetchStaticMapGray: async ({ camera, width, height, routePath = [] }) => {
    const { GrayImage } = app();
    const image = new GrayImage(width, height, 0);
    const route = routePath.map(meters);
    let center, scale, bearing = 0;
    if (camera.kind === "center") {
      center = meters([camera.longitude, camera.latitude]);
      scale = ZOOM_ZERO_METERS / 2 ** camera.zoom;
      bearing = (camera.bearingDeg * Math.PI) / 180;
    } else {
      const [xs, ys] = [0, 1].map((axis) => route.map((point) => point[axis]));
      center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      scale = 1.15 * Math.max((Math.max(...xs) - Math.min(...xs)) / width, (Math.max(...ys) - Math.min(...ys)) / height);
    }
    const cos = Math.cos(bearing), sin = Math.sin(bearing);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const right = (x + 0.5 - width / 2) * scale, up = (height / 2 - y - 0.5) * scale;
        const point = [center[0] + right * cos + up * sin, center[1] - right * sin + up * cos];
        // Streets a block apart, every fourth an avenue, and one road across them all.
        let level = 0;
        for (const value of point) {
          const street = Math.round(value / BLOCK), avenue = street % 4 === 0;
          if (Math.abs(value - street * BLOCK) < (avenue ? 1.4 : 0.8) * scale) level = Math.max(level, avenue ? 120 : 80);
        }
        if (Math.abs(point[1] - 0.45 * point[0] - 210) < 1.8 * scale) level = 130;
        for (let i = 1; i < route.length; i++)
          if (distanceToSegment(point, route[i - 1], route[i]) < 3 * scale) level = 235;
        image.pixels[y * width + x] = level;
      }
    return image;
  },
});
