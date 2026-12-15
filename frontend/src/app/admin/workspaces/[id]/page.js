import WorkspaceDetailView from "../../../../components/admin/WorkspaceDetailView";

export const metadata = {
  title: "Workspace · OpsIntel platform",
};

export default async function WorkspacePage({ params }) {
  const { id } = await params;
  return <WorkspaceDetailView id={id} />;
}
