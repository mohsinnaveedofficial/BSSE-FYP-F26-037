"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/toast";
import { API_BASE_URL, apiClient, normalizeApiError } from "./client";

const notify = {
  success: (title, description) =>
    toast.add({ title, description, type: "success" }),
  error: (title, description) =>
    toast.add({ title, description, type: "error" }),
  info: (title, description) =>
    toast.add({ title, description, type: "info" }),
};

export const queryKeys = {
  me: ["auth", "me"],
  githubRepos: (params) => ["github", "repos", params],
  projects: (params) => ["projects", params],
  project: (id) => ["projects", "detail", id],
  projectCommits: (id, params) => ["projects", id, "commits", params],
  projectReleases: (id, params) => ["projects", id, "releases", params],
  projectIncidents: (id, params) => ["projects", id, "incidents", params],
  projectDetectionChecks: (id, params) => [
    "projects",
    id,
    "detection-checks",
    params,
  ],
  incident: (id) => ["incidents", "detail", id],
  notificationSettings: (projectId) => [
    "projects",
    projectId,
    "notification-settings",
  ],
  notificationDeliveries: (projectId, params) => [
    "projects",
    projectId,
    "notifications",
    params,
  ],
  users: ["users"],
};

export function getGithubAuthUrl() {
  return `${API_BASE_URL}/auth/github`;
}

// ─── Auth ───────────────────────────────────────────────────────────────────

export function useMe(options = {}) {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => {
      const { data } = await apiClient.get("/auth/me");
      return data;
    },
    retry: false,
    staleTime: 60_000,
    ...options,
  });
}

export function useLoginMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/login", payload);
      return data;
    },
    onSuccess: (data) => {
      if (data?.user) {
        queryClient.setQueryData(queryKeys.me, data.user);
      } else {
        queryClient.invalidateQueries({ queryKey: queryKeys.me });
      }
      notify.success("Signed in successfully.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useRegisterMutation() {
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/register", payload);
      return data;
    },
    onSuccess: () => {
      notify.success("Account created. Check your email for the 6-digit OTP.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useVerifyEmailOtpMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/verify-email-otp", payload);
      return data;
    },
    onSuccess: (data) => {
      if (data?.user) {
        queryClient.setQueryData(queryKeys.me, data.user);
      }
      notify.success("Email verified.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useResendVerificationOtpMutation() {
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post(
        "/auth/resend-verification-otp",
        payload
      );
      return data;
    },
    onSuccess: () => {
      notify.success("Verification code sent.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useSendLoginOtpMutation() {
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/login-otp/send", payload);
      return data;
    },
    onSuccess: () => {
      notify.success("One-time sign-in code sent to your email.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useLoginWithOtpMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/login-otp/verify", payload);
      return data;
    },
    onSuccess: (data) => {
      if (data?.user) {
        queryClient.setQueryData(queryKeys.me, data.user);
      }
      notify.success("Signed in with OTP.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useForgotPasswordMutation() {
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/forgot-password", payload);
      return data;
    },
    onSuccess: () => {
      notify.success("If that email exists, a reset code has been sent.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useResetPasswordMutation() {
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/reset-password", payload);
      return data;
    },
    onSuccess: () => {
      notify.success("Password updated. You can now sign in.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useLogoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post("/auth/logout");
      return data;
    },
    onSuccess: () => {
      queryClient.clear();
      notify.success("Signed out.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

// ─── GitHub & Projects ──────────────────────────────────────────────────────

export function useGithubRepos(params = { page: 1, perPage: 30 }, options = {}) {
  return useQuery({
    queryKey: queryKeys.githubRepos(params),
    queryFn: async () => {
      const { data } = await apiClient.get("/github/repos", { params });
      return data;
    },
    retry: false,
    ...options,
  });
}

export function useProjects(params = { page: 1, perPage: 30 }, options = {}) {
  return useQuery({
    queryKey: queryKeys.projects(params),
    queryFn: async () => {
      const { data } = await apiClient.get("/projects", { params });
      return data;
    },
    retry: false,
    ...options,
  });
}

export function useProject(id, options = {}) {
  return useQuery({
    queryKey: queryKeys.project(id),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${id}`);
      return data;
    },
    enabled: Boolean(id),
    retry: false,
    ...options,
  });
}

export function useCreateProjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/projects", payload);
      return data;
    },
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["github", "repos"] });
      notify.success(`Connected ${project.githubRepoFullName}.`);
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useUpdateProjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }) => {
      const { data } = await apiClient.patch(`/projects/${id}`, payload);
      return data;
    },
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.setQueryData(queryKeys.project(project.id), project);
      notify.success("Project settings updated.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useDeleteProjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      await apiClient.delete(`/projects/${id}`);
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["github", "repos"] });
      notify.success("Project disconnected.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useProjectCommits(
  projectId,
  params = { page: 1, perPage: 30 },
  options = {}
) {
  return useQuery({
    queryKey: queryKeys.projectCommits(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/commits`, {
        params,
      });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    ...options,
  });
}

export function useProjectReleases(
  projectId,
  params = { page: 1, perPage: 30 },
  options = {}
) {
  return useQuery({
    queryKey: queryKeys.projectReleases(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/releases`, {
        params,
      });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    ...options,
  });
}

// ─── Incidents & Detection ──────────────────────────────────────────────────

export function useProjectIncidents(
  projectId,
  params = { page: 1, perPage: 30 },
  options = {}
) {
  return useQuery({
    queryKey: queryKeys.projectIncidents(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/incidents`, {
        params,
      });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    ...options,
  });
}

export function useProjectDetectionChecks(
  projectId,
  params = { perPage: 30 },
  options = {}
) {
  return useQuery({
    queryKey: queryKeys.projectDetectionChecks(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(
        `/projects/${projectId}/detection-checks`,
        { params }
      );
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    ...options,
  });
}

export function useIncident(id, options = {}) {
  return useQuery({
    queryKey: queryKeys.incident(id),
    queryFn: async () => {
      const { data } = await apiClient.get(`/incidents/${id}`);
      return data;
    },
    enabled: Boolean(id),
    retry: false,
    ...options,
  });
}

export function useUpdateIncidentStateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, state, reason }) => {
      const { data } = await apiClient.patch(`/incidents/${id}/state`, {
        state,
        reason,
      });
      return data;
    },
    onSuccess: (incident) => {
      queryClient.setQueryData(queryKeys.incident(incident.id), incident);
      queryClient.invalidateQueries({
        queryKey: ["projects", incident.projectId, "incidents"],
      });
      notify.success(`Incident moved to ${incident.state}.`);
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useTriggerManualCheckMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (releaseId) => {
      const { data } = await apiClient.post(`/releases/${releaseId}/check`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      notify.success("Detection check completed.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

// ─── Notifications ──────────────────────────────────────────────────────────

export function useNotificationSettings(projectId, options = {}) {
  return useQuery({
    queryKey: queryKeys.notificationSettings(projectId),
    queryFn: async () => {
      const { data } = await apiClient.get(
        `/projects/${projectId}/notification-settings`
      );
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    ...options,
  });
}

export function useUpdateNotificationSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, ...payload }) => {
      const { data } = await apiClient.put(
        `/projects/${projectId}/notification-settings`,
        payload
      );
      return data;
    },
    onSuccess: (settings, variables) => {
      queryClient.setQueryData(
        queryKeys.notificationSettings(variables.projectId),
        settings
      );
      notify.success("Notification preferences saved.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useSendTestNotificationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, channel }) => {
      const { data } = await apiClient.post(
        `/projects/${projectId}/notifications/test`,
        { channel }
      );
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["projects", variables.projectId, "notifications"],
      });
      notify.success(`Test ${variables.channel.toLowerCase()} notification queued.`);
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useNotificationDeliveries(
  projectId,
  params = { page: 1, perPage: 30 },
  options = {}
) {
  return useQuery({
    queryKey: queryKeys.notificationDeliveries(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(
        `/projects/${projectId}/notifications`,
        { params }
      );
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    ...options,
  });
}

export function useCreateTelegramLinkCodeMutation() {
  return useMutation({
    mutationFn: async (projectId) => {
      const { data } = await apiClient.post(
        `/projects/${projectId}/notifications/telegram/link-code`
      );
      return data;
    },
    onSuccess: () => {
      notify.success("Telegram link code generated.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

// ─── Users (Admin) ──────────────────────────────────────────────────────────

export function useUsers(options = {}) {
  return useQuery({
    queryKey: queryKeys.users,
    queryFn: async () => {
      const { data } = await apiClient.get("/users");
      return data;
    },
    retry: false,
    ...options,
  });
}

export function useUpdateUserRoleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, role }) => {
      const { data } = await apiClient.patch(`/users/${id}/role`, { role });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users });
      notify.success("User role updated.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

