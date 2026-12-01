// Keep sensor-team credentials and analysis thresholds on the backend.
window.ZZANGBOARD_CONFIG = {
  apiBase: "", // Set to the dashboard REST API base, e.g. "/api", to use live data.
  paths: { current: "current", history: "history", usage: "usage" },
  refreshMs: 10_000,
  offlineAfterMs: 120_000,
  requestTimeoutMs: 8_000,
  monthlyUsageHours: [3, 6, 9],
};
