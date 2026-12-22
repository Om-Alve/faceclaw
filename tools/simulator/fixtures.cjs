function signal() {
  const listeners = new Set();
  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit(value) {
      for (const fn of listeners) fn(value);
    },
  };
}
module.exports = function fixtures(app, bridge) {
  const posted = signal(),
    removed = signal(),
    changed = signal(),
    speech = signal(),
    status = signal(),
    end = signal(),
    micLevel = signal();
  const notifications = new Map();
  const phone = { battery: 83, charging: false };
  const minute = 60000;
  const events = ["Design review", "Lunch with Alex", "Cycling club"].map((title, i) => {
    const startMs = Date.now() + [19, 149, 499][i] * minute;
    return {
      id: i + 1,
      title,
      startMs,
      endMs: startMs + 45 * minute,
      allDay: false,
      location: ["Studio", "Market Square", "North Pier"][i],
      calendarName: "Sample",
    };
  });
  // Fictional record sleeve, rendered at the size requested by the widget.
  function getAlbumArt(size) {
    const { GrayImage } = app();
    const art = new GrayImage(size, size, 0);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = x / size,
          v = y / size;
        const moon = Math.hypot(u - 0.66, v - 0.33) < 0.17;
        const ridge = 0.55 + 0.1 * Math.sin(u * 6) + 0.04 * Math.cos(u * 17);
        const lake = 0.72;
        art.pixels[y * size + x] =
          v > lake
            ? 35 + (130 * Math.exp(-Math.abs(u - 0.66) * 9) * (1 + Math.sin(y * 3))) / 2
            : v > ridge
              ? 12
              : moon
                ? 235
                : 40 + 120 * v;
      }
    return art;
  }
  const media = {
    available: true,
    accessEnabled: true,
    packageName: "sim.radio",
    appName: "Radio",
    playbackState: "paused",
    title: "Northern Lights",
    artist: "Juniper Bay",
    album: "Tides",
    positionMs: 67000,
    durationMs: 204000,
    playbackSpeed: 0,
    artVersion: 0,
  };
  const weather = () => ({
    phase: "ready",
    status: "",
    source: "open-meteo",
    locationName: "San Francisco",
    lastUpdatedMs: Date.now(),
    current: {
      temperatureF: 68,
      description: "Partly cloudy",
      humidityPercent: 61,
      windSpeedMph: 9,
      windDirection: "W",
      timestampMs: Date.now(),
      observed: true,
      condition: "partly-cloudy",
      isDaytime: true,
    },
    forecast: ["Today", "Tonight", "Tomorrow"].map((name, i) => ({
      name,
      startTimeMs: Date.now() + i * 12 * 60 * minute,
      temperatureF: [71, 56, 73][i],
      shortForecast: "Mostly clear",
      detailedForecast: "Mostly clear with a light breeze.",
      precipitationPercent: 5,
      windSpeed: "9 mph",
      windDirection: "W",
      isDaytime: i !== 1,
      condition: "clear",
    })),
  });
  function post({ key = "demo", title = "Alex", text = "Meet at the cafe?", appName = "Messages" }) {
    notifications.set(key, {
      key,
      appName,
      title,
      text,
      packageName: "sim." + appName.toLowerCase(),
      category: "msg",
      bigText: "",
      subText: "",
      summaryText: "",
      infoText: "",
      lines: [],
      actions: [],
      postTime: Date.now(),
      when: Date.now(),
    });
    posted.emit(key);
    changed.emit();
  }
  function remove(key) {
    if (!notifications.delete(key)) return false;
    removed.emit(key);
    changed.emit();
    return true;
  }
  post({ key: "mail", appName: "Mail", title: "Studio", text: "The new prints are ready." });
  post({ key: "chat", title: "Sam", text: "See you at noon!" });
  const icon = (key) => app().renderIcon(key === "mail" ? "bell" : "message-circle", 25);
  const keys = () => [...notifications.keys()].reverse();
  return {
    phone,
    post,
    remove,
    keys,
    level: micLevel.emit,
    transcript(text) {
      speech.emit({ text, isFinal: true });
      end.emit();
    },
    native: {
      ...require("./navigation.cjs")(app),
      shouldShowNotificationOnGlasses: () => true,
      isNotificationListenerEnabled: () => true,
      onAndroidNotificationPosted: posted.subscribe,
      onAndroidNotificationRemoved: removed.subscribe,
      onAndroidNotificationsChanged: changed.subscribe,
      readActiveNotifications: (n) =>
        keys()
          .slice(0, n)
          .map((k) => notifications.get(k)),
      ALL_NOTIFICATIONS: Number.MAX_SAFE_INTEGER,
      readActiveNotificationIcons(n) {
        const list = keys().slice(0, n);
        return { icons: list.map(icon), keys: list, stale: false };
      },
      readNotificationIconByKey: (key) => ({ icon: icon(key), stale: false }),
      dismissNotification: remove,
      readPhoneBatteryState: () => phone,
      readUpcomingEvents: () => events.filter((e) => e.endMs > Date.now()),
      getCalendarReadState: () => "ready",
      ensureFineLocationPermission: async () => true,
      notificationListenerState: () => "connected",
      hasLocationPermission: () => true,
      ensureLocationPermission: async () => true,
      ensureCalendarPermission: async () => true,
      WEATHER_SOURCE_NAMES: { "open-meteo": "Open-Meteo" },
      weatherBridge: bridge({
        snapshot: weather,
        onStateChange: signal().subscribe,
        refreshNow: async () => {},
      }),
      mediaBrowserBridge: bridge({ listBrowsableApps: () => [] }),
      mediaControllerBridge: bridge({
        snapshot: () => media,
        getAlbumArt,
        getQueue: () => [],
        getMediaVolumePercent: () => 55,
        onStateChange: signal().subscribe,
        start: async () => {},
      }),
      voiceControlBridge: bridge({
        onTranscript: speech.subscribe,
        onStatus: status.subscribe,
        onSpeechEnd: end.subscribe,
        onMicLevel: micLevel.subscribe,
        startPushToTalk: () => status.emit({ listening: true, status: "Listening", detail: "" }),
        stopPushToTalk: async () => {},
      }),
      LOCAL_MODEL: { label: "Simulator", id: "sim" },
      isLocalModelReady: () => true,
      isLocalModelSupported: () => true,
      streamLocalModel(options) {
        const text = "This is a simulated reply.";
        const timer = setTimeout(() => {
          options.onTextDelta?.(text, text);
          options.onDone({ text, content: [{ type: "text", text }], stopReason: "end_turn" });
        }, 200);
        return { cancel: () => clearTimeout(timer) };
      },
    },
  };
};
