export const INCIDENT_DETECTION_QUEUE = 'incident-detection';

export const DEFAULT_INITIAL_CHECK_DELAY_MS = 3 * 60 * 1000; // 3 minutes
export const DEFAULT_LONG_CHECK_DELAY_MS = 10 * 60 * 1000; // 10 minutes

export const DEFAULT_INITIAL_WINDOW_MINUTES = 3;
export const DEFAULT_LONG_WINDOW_MINUTES = 10;

export const DEFAULT_MIN_TRAFFIC = 5;
export const DEFAULT_MIN_ABSOLUTE_INCREASE = 3;
export const DEFAULT_MIN_EVENTS = 3;
export const DEFAULT_RATE_RATIO_THRESHOLD = 2.0;
export const DEFAULT_COOLDOWN_MINUTES = 30;

export const DEFAULT_LOKI_URL = 'http://localhost:3100';
export const DEFAULT_PROMETHEUS_URL = 'http://localhost:9090';
export const DEFAULT_TELEMETRY_TIMEOUT_MS = 5000;
