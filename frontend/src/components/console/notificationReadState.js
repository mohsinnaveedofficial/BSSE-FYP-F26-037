"use client";

import { useSyncExternalStore } from "react";
import { NOTIFICATIONS, STORAGE_KEY } from "./notificationsData";

export const READ_STATE_EVENT = "opsintel:notifications-read-state";

const knownIds = new Set(NOTIFICATIONS.map((notification) => notification.id));
const DEFAULT_SNAPSHOT = JSON.stringify(
  NOTIFICATIONS.filter((notification) => notification.unread).map((notification) => notification.id)
);
const STORAGE_UNAVAILABLE = "__opsintel_notification_storage_unavailable__";
let inMemorySnapshot = null;

export function defaultUnreadIds() {
  return NOTIFICATIONS.filter((notification) => notification.unread).map((notification) => notification.id);
}

function readSnapshot() {
  if (inMemorySnapshot !== null) return inMemorySnapshot;
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? DEFAULT_SNAPSHOT;
  } catch {
    return STORAGE_UNAVAILABLE;
  }
}

function subscribe(callback) {
  const onStorage = () => {
    inMemorySnapshot = null;
    callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(READ_STATE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(READ_STATE_EVENT, callback);
  };
}

function getServerSnapshot() {
  return DEFAULT_SNAPSHOT;
}

function parseSnapshot(snapshot) {
  const defaults = defaultUnreadIds();
  if (snapshot === STORAGE_UNAVAILABLE) {
    return { ids: defaults, error: "Browser storage is unavailable; showing the default unread state." };
  }

  let parsed;
  try {
    parsed = JSON.parse(snapshot);
  } catch {
    return { ids: defaults, error: "Saved notification read state is invalid; showing the default unread state." };
  }

  if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== "string" || !knownIds.has(id))) {
    return { ids: defaults, error: "Saved notification read state is invalid; showing the default unread state." };
  }

  return { ids: [...new Set(parsed)], error: null };
}

export function useNotificationReadState() {
  const snapshot = useSyncExternalStore(subscribe, readSnapshot, getServerSnapshot);
  return parseSnapshot(snapshot);
}

export function saveUnreadIds(ids) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    return null;
  } catch {
    return "Could not save read state in this browser; changes apply until this page is closed.";
  }
}

export function publishUnreadIds(ids) {
  inMemorySnapshot = JSON.stringify(ids);
  window.dispatchEvent(new CustomEvent(READ_STATE_EVENT, { detail: ids }));
}

export function useNotificationUnreadCount() {
  return useNotificationReadState().ids.length;
}
