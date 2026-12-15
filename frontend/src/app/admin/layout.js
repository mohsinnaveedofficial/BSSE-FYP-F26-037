import AdminGate from "../../components/admin/AdminGate";
import AdminShell from "../../components/admin/AdminShell";

export const metadata = {
  title: "Platform administration · OpsIntel",
};

export default function AdminLayout({ children }) {
  return (
    <AdminGate>
      <AdminShell>{children}</AdminShell>
    </AdminGate>
  );
}
