export const DEFAULT_WORKSPACES = [
  {
    name: "Northwind Labs",
    slug: "northwind-labs",
    initials: "NL",
    role: "Super admin",
    plan: "Scale",
    repositories: 6,
    members: 8,
    incidents: 2,
  },
  {
    name: "Atlas Commerce",
    slug: "atlas-commerce",
    initials: "AC",
    role: "Admin",
    plan: "Team",
    repositories: 4,
    members: 5,
    incidents: 0,
  },
  {
    name: "Helio Systems",
    slug: "helio-systems",
    initials: "HS",
    role: "Admin",
    plan: "Team",
    repositories: 3,
    members: 4,
    incidents: 1,
  },
  {
    name: "Meridian Retail",
    slug: "meridian-retail",
    initials: "MR",
    role: "Member",
    plan: "Enterprise",
    repositories: 9,
    members: 12,
    incidents: 0,
  },
  {
    name: "Kestrel Health",
    slug: "kestrel-health",
    initials: "KH",
    role: "Member",
    plan: "Scale",
    repositories: 5,
    members: 6,
    incidents: 1,
    suspended: true,
  },
];

const WORKSPACE_STORAGE_KEY = "opsintel-workspaces";
const SELECTED_STORAGE_KEY = "opsintel-selected-workspace";
const WORKSPACE_CHANGE_EVENT = "opsintel-workspaces-changed";
const SELECTED_CHANGE_EVENT = "opsintel-selected-workspace-changed";

function handleWorkspaceStorage(event) {
  if (event.key === WORKSPACE_STORAGE_KEY) window.dispatchEvent(new Event(WORKSPACE_CHANGE_EVENT));
  if (event.key === SELECTED_STORAGE_KEY) window.dispatchEvent(new Event(SELECTED_CHANGE_EVENT));
}

export function getWorkspaceSnapshot() {
  return window.localStorage.getItem(WORKSPACE_STORAGE_KEY) ?? "[]";
}

export function getServerWorkspaceSnapshot() {
  return "[]";
}

export function subscribeToWorkspaces(callback) {
  const onStorage = (event) => {
    if (event.key === WORKSPACE_STORAGE_KEY) callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(WORKSPACE_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(WORKSPACE_CHANGE_EVENT, callback);
  };
}

export function readWorkspaces(snapshot) {
  let saved;
  try {
    saved = JSON.parse(snapshot);
  } catch {
    throw new Error("The saved workspace list is not valid JSON.");
  }
  if (!Array.isArray(saved)) throw new Error("The saved workspace list must be an array.");
  if (saved.some((workspace) => !workspace || typeof workspace.name !== "string" || typeof workspace.slug !== "string")) {
    throw new Error("A saved workspace is missing its name or URL slug.");
  }

  const merged = [...DEFAULT_WORKSPACES];
  for (const workspace of saved) {
    const existingIndex = merged.findIndex((entry) => entry.slug === workspace.slug);
    if (existingIndex >= 0) merged[existingIndex] = { ...merged[existingIndex], ...workspace };
    else merged.push(workspace);
  }
  return merged;
}

export function workspaceSlugExists(slug) {
  return readWorkspaces(getWorkspaceSnapshot()).some((workspace) => workspace.slug === slug);
}

export function saveWorkspace(workspace) {
  const current = readWorkspaces(getWorkspaceSnapshot());
  const defaultsOnly = current.filter(
    (entry) => !DEFAULT_WORKSPACES.some((defaultEntry) => defaultEntry.slug === entry.slug),
  );
  const updated = [...defaultsOnly.filter((entry) => entry.slug !== workspace.slug), workspace];
  window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(updated));
  window.localStorage.setItem(SELECTED_STORAGE_KEY, workspace.slug);
  window.dispatchEvent(new Event(WORKSPACE_CHANGE_EVENT));
  window.dispatchEvent(new Event(SELECTED_CHANGE_EVENT));
}

export function getSelectedWorkspace() {
  return window.localStorage.getItem(SELECTED_STORAGE_KEY) ?? "northwind-labs";
}

export function getSelectedWorkspaceSnapshot() {
  return getSelectedWorkspace();
}

export function getServerSelectedWorkspaceSnapshot() {
  return "northwind-labs";
}

export function subscribeToSelectedWorkspace(callback) {
  window.addEventListener("storage", handleWorkspaceStorage);
  window.addEventListener(SELECTED_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", handleWorkspaceStorage);
    window.removeEventListener(SELECTED_CHANGE_EVENT, callback);
  };
}

export function saveSelectedWorkspace(slug) {
  window.localStorage.setItem(SELECTED_STORAGE_KEY, slug);
  window.dispatchEvent(new Event(SELECTED_CHANGE_EVENT));
}

export function markOnboardingComplete() {
  const savedAccount = window.localStorage.getItem("opsintel-preview-account");
  if (!savedAccount) return;

  const account = JSON.parse(savedAccount);
  if (!account || typeof account !== "object") {
    throw new Error("The saved preview account is invalid.");
  }
  window.localStorage.setItem(
    "opsintel-preview-account",
    JSON.stringify({ ...account, onboardingComplete: true }),
  );
}
