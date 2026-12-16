"use client";

import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "@/components/ui/toast";
import { API_BASE_URL, apiClient, normalizeApiError } from "./client";
import {
  executionPollInterval,
  fixAttemptPollInterval,
  remediationErrorMessage,
} from "../remediation";
import { MONITORING_REFRESH_MS } from "../monitoring";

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
  failedWebhookDeliveries: (params) => ["webhooks", "github", "deliveries", "failed", params],
  webhookDeliveries: (params) => ["webhooks", "github", "deliveries", "all", params],
  approvals: (params) => ["remediations", "approvals", params],
  incidentRemediations: (incidentId) => ["incidents", incidentId, "remediations"],
  incidentFixAttempts: (incidentId) => ["incidents", incidentId, "fix-attempts"],
  fixAttempt: (id) => ["fix-attempts", "detail", id],
  projectAuditLog: (projectId, params) => ["projects", projectId, "audit-log", params],
  team: ["teams", "current"],
  githubInstallation: ["github", "installation"],
  invitation: (token) => ["invitations", token],
  projectMetrics: (id, range) => ["projects", id, "metrics", range],
  projectErrorLogs: (id, limit) => ["projects", id, "logs", "errors", limit],
  systemStatus: ["admin", "system-status"],
  adminOverview: ["admin", "overview"],
  adminWorkspaces: (params) => ["admin", "workspaces", params],
  adminAudit: (params) => ["admin", "audit", params],
  adminIntegrations: ["admin", "integrations"],
  adminSettings: ["admin", "settings"],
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

/** Query options for one project's releases. Spread into useQuery or useQueries. */
export function projectReleasesQuery(projectId, params = { page: 1, perPage: 30 }) {
  return {
    queryKey: queryKeys.projectReleases(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/releases`, {
        params,
      });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
  };
}

export function useProjectReleases(
  projectId,
  params = { page: 1, perPage: 30 },
  options = {}
) {
  return useQuery({
    ...projectReleasesQuery(projectId, params),
    ...options,
  });
}

// ─── Incidents & Detection ──────────────────────────────────────────────────

/** Query options for one project's incidents. Spread into useQuery or useQueries. */
export function projectIncidentsQuery(projectId, params = { page: 1, perPage: 30 }) {
  return {
    queryKey: queryKeys.projectIncidents(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/incidents`, {
        params,
      });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
  };
}

/** Query options for one project's metrics over a range. Spread into useQuery or useQueries. */
export function projectMetricsQuery(projectId, range) {
  return {
    queryKey: queryKeys.projectMetrics(projectId, range),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/metrics`, { params: { range } });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
  };
}

/**
 * Metrics for every project, fetched in parallel. `responses` holds the projects
 * that answered. `isPending` is true until every query has finished.
 */
export function useMetricsAcrossProjects(projects, range = "1h") {
  const results = useQueries({ queries: projects.map((project) => projectMetricsQuery(project.id, range)) });
  return {
    responses: results.map((result) => result.data).filter(Boolean),
    isPending: results.some((result) => result.isPending),
  };
}

export function useProjectIncidents(
  projectId,
  params = { page: 1, perPage: 30 },
  options = {}
) {
  return useQuery({
    ...projectIncidentsQuery(projectId, params),
    ...options,
  });
}

/**
 * Runs one query per project and merges the items. Each item gets `projectId`
 * and `project` so callers can label rows. `partial` is true when some projects
 * failed; `truncated` is true when a project has more rows than were fetched.
 */
function useFanOutQueries(projects, buildQuery) {
  const results = useQueries({
    queries: projects.map((project) => buildQuery(project.id)),
  });
  const failed = results.filter((result) => result.isError);
  const items = results.flatMap((result, index) =>
    (result.data?.items ?? []).map((item) => ({
      ...item,
      projectId: item.projectId ?? projects[index].id,
      project: projects[index],
    }))
  );
  const truncated = results.some(
    (result) => result.data && result.data.total > result.data.items.length
  );
  return {
    items,
    isPending: results.some((result) => result.isPending),
    isError: results.length > 0 && failed.length === results.length,
    partial: failed.length > 0 && failed.length < results.length,
    errors: failed.map((result) => result.error),
    truncated,
    refetch: () => Promise.all(results.map((result) => result.refetch())),
  };
}

/** Incidents for every project in `projects`, merged into one list. */
export function useIncidentsAcrossProjects(projects, params = { page: 1, perPage: 100 }) {
  return useFanOutQueries(projects, (projectId) =>
    projectIncidentsQuery(projectId, params)
  );
}

/** Releases for every project in `projects`, merged into one list. */
export function useReleasesAcrossProjects(projects, params = { page: 1, perPage: 100 }) {
  return useFanOutQueries(projects, (projectId) =>
    projectReleasesQuery(projectId, params)
  );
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

// ─── Repository onboarding ──────────────────────────────────────────────────

/**
 * Detects the stack and plans the files. The server stores the detection on
 * the project, so the project query is refreshed on success.
 */
export function useOnboardingPreviewMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (projectId) => {
      const { data } = await apiClient.post(`/projects/${projectId}/onboarding/preview`);
      return data;
    },
    onSuccess: (_, projectId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) });
    },
  });
}

/**
 * Opens the onboarding pull request. Errors are returned to the caller
 * (not toasted) because the stepper shows them next to the button.
 */
export function useOpenOnboardingPullRequestMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (projectId) => {
      const { data } = await apiClient.post(`/projects/${projectId}/onboarding/pull-request`);
      return data;
    },
    onSuccess: (_, projectId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) });
    },
  });
}

// ─── Remediations & approvals ───────────────────────────────────────────────

/** Polls every 5 seconds while any item is APPROVED or EXECUTING, then stops. */
function remediationPollInterval(data) {
  const items = Array.isArray(data) ? data : data?.items;
  return executionPollInterval(items);
}

/** Remediations across the caller's projects. Optional `status`, `page`, `perPage`. */
export function useApprovals(params = { page: 1, perPage: 50 }, options = {}) {
  return useQuery({
    queryKey: queryKeys.approvals(params),
    queryFn: async () => {
      const { data } = await apiClient.get("/approvals", { params });
      return data;
    },
    retry: false,
    refetchInterval: (query) => remediationPollInterval(query.state.data),
    ...options,
  });
}

export function useIncidentRemediations(incidentId, options = {}) {
  return useQuery({
    queryKey: queryKeys.incidentRemediations(incidentId),
    queryFn: async () => {
      const { data } = await apiClient.get(`/incidents/${incidentId}/remediations`);
      return data;
    },
    enabled: Boolean(incidentId),
    retry: false,
    refetchInterval: (query) => remediationPollInterval(query.state.data),
    ...options,
  });
}

/** Fix attempts for one incident, newest first. Polls every 5 seconds while an attempt is running. */
export function useIncidentFixAttempts(incidentId, options = {}) {
  return useQuery({
    queryKey: queryKeys.incidentFixAttempts(incidentId),
    queryFn: async () => {
      const { data } = await apiClient.get(`/incidents/${incidentId}/fix-attempts`);
      return data;
    },
    enabled: Boolean(incidentId),
    retry: false,
    refetchInterval: (query) => fixAttemptPollInterval(query.state.data),
    ...options,
  });
}

/** One fix attempt with its patch and test runs. Polls every 5 seconds while it is running. */
export function useFixAttempt(id, options = {}) {
  return useQuery({
    queryKey: queryKeys.fixAttempt(id),
    queryFn: async () => {
      const { data } = await apiClient.get(`/fix-attempts/${id}`);
      return data;
    },
    enabled: Boolean(id),
    retry: false,
    refetchInterval: (query) => fixAttemptPollInterval(query.state.data),
    ...options,
  });
}

/** Fix attempts for several incidents at once, for list views. One query per incident id. */
export function useIncidentsFixAttempts(incidentIds = []) {
  return useQueries({
    queries: incidentIds.map((incidentId) => ({
      queryKey: queryKeys.incidentFixAttempts(incidentId),
      queryFn: async () => {
        const { data } = await apiClient.get(`/incidents/${incidentId}/fix-attempts`);
        return data;
      },
      retry: false,
      refetchInterval: (query) => fixAttemptPollInterval(query.state.data),
    })),
  });
}

function invalidateRemediations(queryClient, incidentId) {
  queryClient.invalidateQueries({ queryKey: ["remediations"] });
  queryClient.invalidateQueries({ queryKey: ["fix-attempts"] });
  if (incidentId) {
    queryClient.invalidateQueries({ queryKey: queryKeys.incidentRemediations(incidentId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.incidentFixAttempts(incidentId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.incident(incidentId) });
  }
}

/**
 * Member or admin request for a ROLLBACK or NOTIFY_ONLY remediation. A new
 * Idempotency-Key per call stops a double click from creating two requests.
 */
export function useRequestRemediationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ incidentId, type, comment, idempotencyKey }) => {
      const { data } = await apiClient.post(
        `/incidents/${incidentId}/remediations`,
        { type, comment: comment || undefined },
        { headers: { "Idempotency-Key": idempotencyKey } }
      );
      return data;
    },
    onSuccess: (remediation, variables) => {
      invalidateRemediations(queryClient, variables.incidentId);
      if (remediation.status === "REFUSED") {
        notify.error("The request was refused by safety rules. See the reasons below.");
      } else {
        notify.success("Approval requested. An admin has been notified.");
      }
    },
    onError: (err) => {
      notify.error(remediationErrorMessage(err));
    },
  });
}

export function useApproveRemediationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, comment }) => {
      const { data } = await apiClient.post(`/remediations/${id}/approve`, {
        comment: comment || undefined,
      });
      return data;
    },
    onSuccess: (remediation) => {
      invalidateRemediations(queryClient, remediation.incidentId);
      if (remediation.type === "ROLLBACK") {
        notify.success("Rollback approved and queued. Progress updates every 5 seconds.");
      } else if (remediation.type === "PROPOSE_PR") {
        notify.success("Fix attempt queued. Progress appears in the fix attempt panel.");
      } else {
        notify.success("Approved. The developer has been notified.");
      }
    },
    onError: (err) => {
      notify.error(remediationErrorMessage(err));
    },
  });
}

export function useRejectRemediationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, comment }) => {
      const { data } = await apiClient.post(`/remediations/${id}/reject`, {
        comment: comment || undefined,
      });
      return data;
    },
    onSuccess: (remediation) => {
      invalidateRemediations(queryClient, remediation.incidentId);
      notify.success("Recommendation rejected. The incident stays open.");
    },
    onError: (err) => {
      notify.error(remediationErrorMessage(err));
    },
  });
}

/**
 * Stops an open fix attempt. The server accepts this from any team member with
 * access. The console shows the button to admins only.
 */
export function useAbandonFixAttemptMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }) => {
      const { data } = await apiClient.post(`/fix-attempts/${id}/abandon`);
      return data;
    },
    onSuccess: (attempt) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.fixAttempt(attempt.id) });
      invalidateRemediations(queryClient, attempt.incidentId);
      notify.success("Fix attempt stopped. Nothing was opened.");
    },
    onError: (err) => {
      notify.error(remediationErrorMessage(err));
    },
  });
}

/**
 * Time series and deploy markers for one project. Refetches every 30 seconds.
 * A telemetry outage comes back as a 200 with a status, so retries are off.
 */
export function useProjectMetrics(projectId, range, options = {}) {
  return useQuery({
    queryKey: queryKeys.projectMetrics(projectId, range),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/metrics`, { params: { range } });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    refetchInterval: MONITORING_REFRESH_MS,
    ...options,
  });
}

/** Recent error-level log lines for one project, grouped by fingerprint. Refetches every 30 seconds. */
export function useProjectErrorLogs(projectId, limit = 50, options = {}) {
  return useQuery({
    queryKey: queryKeys.projectErrorLogs(projectId, limit),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/logs/errors`, { params: { limit } });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    refetchInterval: MONITORING_REFRESH_MS,
    ...options,
  });
}

/** Health of the platform's own dependencies. Super admins only; the server answers 403 to anyone else. */
export function useSystemStatus(options = {}) {
  return useQuery({
    queryKey: queryKeys.systemStatus,
    queryFn: async () => {
      const { data } = await apiClient.get("/admin/system-status");
      return data;
    },
    retry: false,
    refetchInterval: MONITORING_REFRESH_MS,
    ...options,
  });
}

/** Audit entries for one project, newest first. Owners only. */
export function useProjectAuditLog(projectId, params = { page: 1, perPage: 30 }, options = {}) {
  return useQuery({
    queryKey: queryKeys.projectAuditLog(projectId, params),
    queryFn: async () => {
      const { data } = await apiClient.get(`/projects/${projectId}/audit-log`, { params });
      return data;
    },
    enabled: Boolean(projectId),
    retry: false,
    ...options,
  });
}

// ─── Platform admin (super admins only; the API answers 403 to anyone else) ─

/** Platform-wide counts, recent incidents and audit entries. */
export function useAdminOverview(options = {}) {
  return useQuery({
    queryKey: queryKeys.adminOverview,
    queryFn: async () => {
      const { data } = await apiClient.get("/admin/overview");
      return data;
    },
    retry: false,
    ...options,
  });
}

/** Team workspaces owned by team admins, newest first. */
export function useAdminWorkspaces(params = { page: 1, perPage: 30 }, options = {}) {
  return useQuery({
    queryKey: queryKeys.adminWorkspaces(params),
    queryFn: async () => {
      const { data } = await apiClient.get("/admin/workspaces", { params });
      return data;
    },
    placeholderData: (previous) => previous,
    retry: false,
    ...options,
  });
}

/** Audit entries across all projects and platform actions, newest first. */
export function useAdminAudit(params = { page: 1, perPage: 30 }, options = {}) {
  return useQuery({
    queryKey: queryKeys.adminAudit(params),
    queryFn: async () => {
      const { data } = await apiClient.get("/admin/audit", { params });
      return data;
    },
    placeholderData: (previous) => previous,
    retry: false,
    ...options,
  });
}

/** GitHub App installations and how many connected repositories each one covers. */
export function useAdminIntegrations(options = {}) {
  return useQuery({
    queryKey: queryKeys.adminIntegrations,
    queryFn: async () => {
      const { data } = await apiClient.get("/admin/integrations");
      return data;
    },
    retry: false,
    ...options,
  });
}

/** Read-only view of the running configuration. Secrets appear only as set or not set. */
export function useAdminSettings(options = {}) {
  return useQuery({
    queryKey: queryKeys.adminSettings,
    queryFn: async () => {
      const { data } = await apiClient.get("/admin/settings");
      return data;
    },
    retry: false,
    ...options,
  });
}

/** One workspace with its admin, members and repositories. Platform owners only. */
export function useAdminWorkspace(id, options = {}) {
  return useQuery({
    queryKey: ["admin", "workspace", id],
    queryFn: async () => {
      const { data } = await apiClient.get(`/admin/workspaces/${encodeURIComponent(id)}`);
      return data;
    },
    enabled: Boolean(id),
    retry: false,
    ...options,
  });
}

export function useRenameAdminWorkspaceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name }) => {
      const { data } = await apiClient.patch(`/admin/workspaces/${encodeURIComponent(id)}`, { name });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "workspace"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "workspaces"] });
      notify.success("Workspace renamed.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

/** Moves a repository to another account. The account's workspace then sees it. */
export function useAssignProjectOwnerMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, ownerId }) => {
      const { data } = await apiClient.patch(`/admin/projects/${encodeURIComponent(projectId)}/owner`, { ownerId });
      return data;
    },
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "workspace"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "audit"] });
      queryClient.setQueryData(queryKeys.project(project.id), (old) => (old ? { ...old, ownerId: project.ownerId } : old));
      notify.success("Repository linked to the account.");
    },
    onError: (err) => {
      notify.error(normalizeApiError(err).message);
    },
  });
}

/** Re-queues a failed GitHub webhook delivery. Platform owners only. */
export function useRetryWebhookDeliveryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      const { data } = await apiClient.post(`/webhooks/github/deliveries/${encodeURIComponent(id)}/retry`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhooks", "github", "deliveries"] });
      notify.success("Delivery queued again.");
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

// ─── Webhooks (Admin) ───────────────────────────────────────────────────────

/**
 * GitHub webhook deliveries for the caller's workspace, newest first. `status`
 * narrows the list. Omit it to see every status. Admins and super admins only.
 */
export function useWebhookDeliveries(params = { page: 1, perPage: 30 }, options = {}) {
  return useQuery({
    queryKey: queryKeys.webhookDeliveries(params),
    queryFn: async () => {
      const { data } = await apiClient.get("/webhooks/github/deliveries", { params });
      return data;
    },
    placeholderData: (previous) => previous,
    retry: false,
    ...options,
  });
}

/** Failed GitHub webhook deliveries. The API allows super admins and admins only. */
export function useFailedWebhookDeliveries(
  params = { page: 1, perPage: 30 },
  options = {}
) {
  return useQuery({
    queryKey: queryKeys.failedWebhookDeliveries(params),
    queryFn: async () => {
      const { data } = await apiClient.get("/webhooks/github/deliveries/failed", {
        params,
      });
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

