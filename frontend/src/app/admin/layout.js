import AdminShell from "../../components/admin/AdminShell";

export const metadata = {
  title: "Platform administration · OpsIntel",
};

export default function AdminLayout({ children }) {
  return <AdminShell>{children}</AdminShell>;
}
