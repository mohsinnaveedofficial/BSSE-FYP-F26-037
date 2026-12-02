import TeamMembersView from "../../../../components/console/TeamMembersView";

export const metadata = {
  title: { absolute: "Team · OpsIntel console · OpsIntel" },
  description: "Manage your team and invite members.",
};

export default function TeamMembersPage() {
  return <TeamMembersView />;
}
