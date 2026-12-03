import WorkspaceSettingsView from "../../../components/console/WorkspaceSettingsView";

export const metadata = {
  title: { absolute: "Workspace settings · OpsIntel console · OpsIntel" },
  description: "Manage workspace delivery, notifications, and access policy.",
};

export default function WorkspaceSettingsPage() {
  return <WorkspaceSettingsView />;
}
