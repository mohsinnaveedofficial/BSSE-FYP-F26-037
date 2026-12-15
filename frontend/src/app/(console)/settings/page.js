import WorkspaceSettingsView from "../../../components/console/WorkspaceSettingsView";

export const metadata = {
  title: { absolute: "Workspace settings · OpsIntel console · OpsIntel" },
  description: "Workspace name, setup state, people and GitHub connection for your team.",
};

export default function WorkspaceSettingsPage() {
  return <WorkspaceSettingsView />;
}
