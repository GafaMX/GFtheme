import { safeStorage } from "../storage/safeStorage";
import { SDK_VERSION } from "../version";
import type { SdkAnalyticsEvent, TrackInput } from "./events";

export type TrackerConfig = {
  hubUrl: string;
  companyId: number;
  brandId?: number;
  sdkVersion?: string;
  enabled?: boolean;
};

export type HubUser = {
  id: number | null;
  name?: string | null;
  email?: string | null;
};

export type SdkTracker = {
  sessionId: string;
  track(input: TrackInput): void;
  heartbeat(widgets: string[]): void;
  getUser(): HubUser;
  setUserId(userId: number | null): void;
  setUser(user: HubUser): void;
  flush(): void;
  dispose(): void;
};

const SESSION_KEY = "gafa-sdk:hub-session";
const USER_KEY = "gafa-sdk:hub-user";
const LEGACY_PROFILE_KEY = "gafa-sdk:hub-profile";
// The Hub directory uses identity from logins and reservations for loyalty.
const PROFILE_EVENTS = new Set<SdkAnalyticsEvent["event"]>([
  "auth.login_succeeded",
  "reservation.confirmed",
  "reservation.waitlisted",
]);

function readSessionId(): string {
  const existing = safeStorage.getItem("session", SESSION_KEY);
  if (existing) return existing;
  const id = createId();
  safeStorage.setItem("session", SESSION_KEY, id);
  return id;
}

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function normalizeHubUrl(hubUrl: string): string {
  return hubUrl.replace(/\/+$/, "");
}

export function createSdkTracker(config: TrackerConfig): SdkTracker {
  const enabled = config.enabled !== false && Boolean(config.hubUrl) && Number.isFinite(config.companyId);
  const sessionId = readSessionId();
  const queue: SdkAnalyticsEvent[] = [];
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const sdkVersion = config.sdkVersion ?? SDK_VERSION;
  let userId = readStoredUserId();
  let userName: string | null = null;
  let userEmail: string | null = null;
  storageRemove(LEGACY_PROFILE_KEY);

  function enqueue(input: TrackInput) {
    if (!enabled || disposed) return;
    const page =
      typeof window !== "undefined"
        ? { host: window.location.hostname, path: window.location.pathname }
        : { host: null, path: null };
    const props = { ...(input.props ?? {}) };
    delete props.user_name;
    delete props.user_email;
    const eventUserId = input.user_id ?? userId;
    if (eventUserId === userId && PROFILE_EVENTS.has(input.event)) {
      if (userName) props.user_name = userName;
      if (userEmail) props.user_email = userEmail;
    }
    queue.push({
      event: input.event,
      ts: new Date().toISOString(),
      session_id: sessionId,
      company_id: config.companyId,
      brand_id: input.brand_id ?? config.brandId ?? null,
      location_id: input.location_id ?? null,
      user_id: eventUserId,
      widget: input.widget ?? null,
      sdk_version: sdkVersion,
      host: page.host,
      path: page.path,
      props: Object.keys(props).length ? props : undefined,
    });
    if (queue.length >= 8) {
      flush();
      return;
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, 400);
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!enabled || queue.length === 0) return;
    const events = queue.splice(0, queue.length);
    const url = `${normalizeHubUrl(config.hubUrl)}/v1/events`;
    const payload = JSON.stringify({ events });
    // sendBeacon usa credentials:include. No lo usamos: un Hub con ACAO *
    // lo bloquea, y si el beacon “hace queue” el fetch de respaldo no corre.
    if (typeof fetch === "function") {
      void fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
        mode: "cors",
        credentials: "omit",
      }).catch(() => undefined);
    }
  }

  function flushWhenHidden() {
    if (document.visibilityState === "hidden") flush();
  }
  if (enabled && typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    window.addEventListener("visibilitychange", flushWhenHidden);
  }

  function applyUser(next: HubUser) {
    if (disposed) return;
    if (userId !== next.id || next.id === null) {
      userName = null;
      userEmail = null;
    }
    userId = next.id;
    if (next.id === null) {
      storageRemove(USER_KEY);
      for (const event of queue) {
        if (!event.props) continue;
        delete event.props.user_name;
        delete event.props.user_email;
      }
      return;
    }

    if (next.name !== undefined) userName = next.name?.trim() || null;
    if (next.email !== undefined) userEmail = next.email?.trim() || null;
    storageSet(USER_KEY, String(next.id));
  }

  return {
    sessionId,
    track: enqueue,
    heartbeat(widgets) {
      enqueue({
        event: "sdk.heartbeat",
        widget: widgets[0] ?? null,
        props: { widgets },
      });
      flush();
    },
    getUser() {
      return { id: userId, name: userName, email: userEmail };
    },
    setUserId(next) {
      applyUser({ id: next });
    },
    setUser: applyUser,
    flush,
    dispose() {
      disposed = true;
      if (enabled && typeof window !== "undefined") {
        window.removeEventListener("pagehide", flush);
        window.removeEventListener("visibilitychange", flushWhenHidden);
      }
      flush();
    },
  };
}

export const noopTracker: SdkTracker = {
  sessionId: "noop",
  track() {},
  heartbeat() {},
  getUser() {
    return { id: null, name: null, email: null };
  },
  setUserId() {},
  setUser() {},
  flush() {},
  dispose() {},
};

function storageGet(key: string): string | null {
  return safeStorage.getItem("local", key) ?? safeStorage.getItem("session", key);
}

function storageSet(key: string, value: string): void {
  if (!safeStorage.setItem("local", key, value)) {
    safeStorage.setItem("session", key, value);
  }
}

function storageRemove(key: string): void {
  safeStorage.removeItem("local", key);
  safeStorage.removeItem("session", key);
}

function readStoredUserId(): number | null {
  const raw = storageGet(USER_KEY);
  const id = raw ? Number(raw) : NaN;
  return Number.isFinite(id) && id > 0 ? id : null;
}
