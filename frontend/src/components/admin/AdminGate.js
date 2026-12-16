"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import BrandLoader from "@/components/brand/BrandLoader";
import { ErrorState } from "@/components/console/QueryStates";
import { useMe } from "@/lib/api/hooks";
import { homeForRole } from "@/lib/routing";

/**
 * Only super admins may use /admin. Signed-out visitors go to sign in and come
 * back here. Any other account is sent to its own home. The admin pages are not
 * rendered until the role is known.
 */
export default function AdminGate({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: me, isPending, isError, error, refetch } = useMe();
  const status = error?.response?.status;
  const signedOut = isError && (status === 401 || status === 403);
  const wrongRole = Boolean(me) && me.role !== "super_admin";

  useEffect(() => {
    if (signedOut) {
      router.replace(`/auth/login?next=${encodeURIComponent(pathname)}`);
    } else if (wrongRole) {
      router.replace(homeForRole(me.role));
    }
  }, [signedOut, wrongRole, me, pathname, router]);

  if (signedOut) return <BrandLoader label="Redirecting to sign in" />;
  if (isPending || wrongRole) return <BrandLoader label="Checking access" />;
  if (isError) {
    return <ErrorState error={error} onRetry={() => refetch()} title="Could not check your access." />;
  }
  return children;
}
