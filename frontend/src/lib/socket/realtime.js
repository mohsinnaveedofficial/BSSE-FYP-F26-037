"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { toast } from "@/components/ui/toast";
import { API_BASE_URL } from "../api/client";
import { queryKeys } from "../api/hooks";

const WS_BASE_URL = process.env.NEXT_PUBLIC_WS_URL || API_BASE_URL;
const REALTIME_NAMESPACE = "/realtime";

// The backend does not serve /realtime yet. The socket is only attempted when
// NEXT_PUBLIC_REALTIME_ENABLED is "true", so an unavailable server never causes
// failed WebSocket requests or console noise. Without a live socket, the console
// polls incidents instead.
const REALTIME_ENABLED = process.env.NEXT_PUBLIC_REALTIME_ENABLED === "true";

export const INCIDENT_POLL_INTERVAL_MS = 15_000;

export const SocketClientEvents = {
  PROJECT_SUBSCRIBE: "project.subscribe",
  PROJECT_UNSUBSCRIBE: "project.unsubscribe",
  INCIDENT_SUBSCRIBE: "incident.subscribe",
  INCIDENT_UNSUBSCRIBE: "incident.unsubscribe",
};

export const SocketServerEvents = {
  INCIDENT_CREATED: "incident.created",
  INCIDENT_UPDATED: "incident.updated",
  INCIDENT_SUSPECTS_RANKED: "incident.suspects_ranked",
  DETECTION_CHECK_COMPLETED: "detection.check_completed",
  RELEASE_STATUS_CHANGED: "release.status_changed",
  NOTIFICATION_DELIVERY_UPDATED: "notification.delivery_updated",
  REMEDIATION_UPDATED: "remediation.updated",
};

let sharedSocket = null;

export function getRealtimeSocket() {
  if (typeof window === "undefined" || !REALTIME_ENABLED) return null;
  if (!sharedSocket) {
    sharedSocket = io(`${WS_BASE_URL}${REALTIME_NAMESPACE}`, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      autoConnect: false,
      reconnectionAttempts: 3,
      reconnectionDelay: 5000,
    });
    // Connection errors are expected while the namespace is missing. Swallow
    // them here so the polling fallback is the only consequence.
    sharedSocket.on("connect_error", () => { });
  }
  return sharedSocket;
}

/**
 * Connects to the backend /realtime Socket.IO namespace when it is enabled,
 * subscribes to the active project/incident rooms, invalidates TanStack Query
 * caches, and triggers toasts on real-time events.
 *
 * Returns `connected`, which stays false when the socket is disabled or
 * unreachable. Callers use it to decide whether to poll.
 */
export function useRealtimeEvents({
  enabled = true,
  projectId = null,
  incidentId = null,
} = {}) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    const onIncidentCreated = (event) => {
      const incident = event?.payload?.incident;
      if (event?.projectId) {
        queryClient.invalidateQueries({
          queryKey: ["projects", event.projectId, "incidents"],
        });
      }
      toast.add({
        title: incident?.title || "New incident detected",
        description: incident?.severity
          ? `Severity: ${incident.severity}`
          : undefined,
        type: "error",
      });
    };

    const onIncidentUpdated = (event) => {
      const payload = event?.payload;
      if (payload?.incidentId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.incident(payload.incidentId),
        });
      }
      if (event?.projectId) {
        queryClient.invalidateQueries({
          queryKey: ["projects", event.projectId, "incidents"],
        });
      }
      if (payload?.toState) {
        toast.add({
          title: `Incident state updated to ${payload.toState}`,
          type: "info",
        });
      }
    };

    const onSuspectsRanked = (event) => {
      const payload = event?.payload;
      if (payload?.incidentId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.incident(payload.incidentId),
        });
      }
      toast.add({ title: "Suspect commits ranked", type: "info" });
    };

    const onCheckCompleted = (event) => {
      if (event?.projectId) {
        queryClient.invalidateQueries({
          queryKey: ["projects", event.projectId, "detection-checks"],
        });
      }
    };

    const onReleaseChanged = (event) => {
      if (event?.projectId) {
        queryClient.invalidateQueries({
          queryKey: ["projects", event.projectId, "releases"],
        });
      }
    };

    const onDeliveryUpdated = (event) => {
      if (event?.projectId) {
        queryClient.invalidateQueries({
          queryKey: ["projects", event.projectId, "notifications"],
        });
      }
    };

    const onRemediationUpdated = (event) => {
      const payload = event?.payload;
      if (payload?.incidentId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.incident(payload.incidentId),
        });
      }
      if (payload?.status) {
        toast.add({
          title: `Remediation (${payload.type}) is ${payload.status}`,
          type: "info",
        });
      }
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on(SocketServerEvents.INCIDENT_CREATED, onIncidentCreated);
    socket.on(SocketServerEvents.INCIDENT_UPDATED, onIncidentUpdated);
    socket.on(SocketServerEvents.INCIDENT_SUSPECTS_RANKED, onSuspectsRanked);
    socket.on(SocketServerEvents.DETECTION_CHECK_COMPLETED, onCheckCompleted);
    socket.on(SocketServerEvents.RELEASE_STATUS_CHANGED, onReleaseChanged);
    socket.on(
      SocketServerEvents.NOTIFICATION_DELIVERY_UPDATED,
      onDeliveryUpdated,
    );
    socket.on(SocketServerEvents.REMEDIATION_UPDATED, onRemediationUpdated);

    if (!socket.connected) {
      socket.connect();
    }

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off(SocketServerEvents.INCIDENT_CREATED, onIncidentCreated);
      socket.off(SocketServerEvents.INCIDENT_UPDATED, onIncidentUpdated);
      socket.off(SocketServerEvents.INCIDENT_SUSPECTS_RANKED, onSuspectsRanked);
      socket.off(
        SocketServerEvents.DETECTION_CHECK_COMPLETED,
        onCheckCompleted,
      );
      socket.off(SocketServerEvents.RELEASE_STATUS_CHANGED, onReleaseChanged);
      socket.off(
        SocketServerEvents.NOTIFICATION_DELIVERY_UPDATED,
        onDeliveryUpdated,
      );
      socket.off(SocketServerEvents.REMEDIATION_UPDATED, onRemediationUpdated);
    };
  }, [enabled, queryClient]);

  useEffect(() => {
    if (!enabled || !projectId) return;
    const socket = getRealtimeSocket();
    if (!socket) return;

    socket.emit(SocketClientEvents.PROJECT_SUBSCRIBE, { projectId });
    return () => {
      socket.emit(SocketClientEvents.PROJECT_UNSUBSCRIBE, { projectId });
    };
  }, [enabled, projectId, connected]);

  useEffect(() => {
    if (!enabled || !incidentId) return;
    const socket = getRealtimeSocket();
    if (!socket) return;

    socket.emit(SocketClientEvents.INCIDENT_SUBSCRIBE, { incidentId });
    return () => {
      socket.emit(SocketClientEvents.INCIDENT_UNSUBSCRIBE, { incidentId });
    };
  }, [enabled, incidentId, connected]);

  return { connected };
}

/**
 * Polling fallback for when the realtime socket is not connected. Refetches
 * every active incident query (lists and details) every 15 seconds. Mount this
 * once, in the console shell, so polling does not multiply per page.
 */
export function useIncidentPolling({ enabled = true } = {}) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => {
      queryClient.invalidateQueries({
        predicate: (query) => query.queryKey.includes("incidents"),
      });
    }, INCIDENT_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [enabled, queryClient]);
}
