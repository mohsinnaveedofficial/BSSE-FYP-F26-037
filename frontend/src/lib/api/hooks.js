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
  team: ["teams", "current"],
  githubInstallation: ["github", "installation"],
  invitation: (token) => ["invitations", token],
};

export function getGithubAuthUrl() {
  return `${API_BASE_URL}/auth/github`;
}

/** True when the API says the account has no usable GitHub link. */
export function isGithubNotConnectedError(err) {
  const data = err?.response?.data;
  return (
    err?.response?.status === 403 &&
    (data?.error === "GITHUB_NOT_CONNECTED" || data?.error === "GITHUB_TOKEN_REVOKED")
  );
}

export function isAdminRole(role) {
  return role === "admin" || role === "super_admin";
}

export const ROLE_LABELS = {
  super_admin: "Owner",
  admin: "Admin",
  member: "Member",
};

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

/**
 * Starts the "Connect GitHub" OAuth flow for the signed-in user. Asking the
 * API for the URL first means an expired access token is refreshed before
 * the browser leaves the app.
 */
export function useConnectGithubMutation() {
  return useMutation({
    mutationFn: async ({ returnTo } = {}) => {
      const { data } = await apiClient.post("/auth/github/connect-url", {
        returnTo,
      });
      return data;
    },
    onSuccess: (data) => {
      window.location.assign(data.url);
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useGithubInstallation(options = {}) {
  return useQuery({
    queryKey: queryKeys.githubInstallation,
    queryFn: async () => {
      const { data } = await apiClient.get("/github/installation");
      return data;
    },
    retry: false,
    ...options,
  });
}

// ─── Team & invitations ─────────────────────────────────────────────────────

export function useTeam(options = {}) {
  return useQuery({
    queryKey: queryKeys.team,
    queryFn: async () => {
      const { data } = await apiClient.get("/teams/current");
      return data;
    },
    retry: false,
    ...options,
  });
}

export function useRenameTeamMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name) => {
      const { data } = await apiClient.patch("/teams/current", { name });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.team });
      queryClient.invalidateQueries({ queryKey: queryKeys.me });
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useCompleteOnboardingMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post("/teams/current/onboarding/complete");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.me });
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useInviteMemberMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (email) => {
      const { data } = await apiClient.post("/teams/current/invitations", { email });
      return data;
    },
    onSuccess: (invitation) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.team });
      notify.success(`Invitation sent to ${invitation.email}.`);
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useRevokeInvitationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      await apiClient.delete(`/teams/current/invitations/${id}`);
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.team });
      notify.success("Invitation revoked.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

export function useInvitationPreview(token, options = {}) {
  return useQuery({
    queryKey: queryKeys.invitation(token),
    queryFn: async () => {
      const { data } = await apiClient.get(`/auth/invitations/${encodeURIComponent(token)}`);
      return data;
    },
    enabled: Boolean(token),
    retry: false,
    ...options,
  });
}

export function useAcceptInvitationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post("/auth/invitations/accept", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.me });
      notify.success("Welcome aboard. Your account is ready.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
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
      // The API returns the bare user; refetch the full profile (team, GitHub).
      queryClient.invalidateQueries({ queryKey: queryKeys.me });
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
      // The API returns the bare user; refetch the full profile (team, GitHub).
      queryClient.invalidateQueries({ queryKey: queryKeys.me });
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
      // The API returns the bare user; refetch the full profile (team, GitHub).
      queryClient.invalidateQueries({ queryKey: queryKeys.me });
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

