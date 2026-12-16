import AdminGate from "../../components/admin/AdminGate";
import AdminShell from "../../components/admin/AdminShell";

export const metadata = {
  title: "Platform administration · OpsIntel",
};

import { Suspense } from "react";

// AdminGate reads the current path at runtime. The boundary lets dynamic admin routes prerender.
export default function AdminLayout({ children }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#f4f2ec]" aria-busy="true" />}>
      <AdminGate>
        <AdminShell>{children}</AdminShell>
      </AdminGate>
    </Suspense>
  );
}
