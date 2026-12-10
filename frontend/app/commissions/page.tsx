import { ModuleUnavailable } from "@/components/module-unavailable";
import { PERMISSIONS } from "@/lib/permissions.mjs";

export default function Page() {
  return (
    <ModuleUnavailable
      area="Commissions"
      permission={PERMISSIONS.COMMISSIONS_VIEW}
      summary="Commission arrangements, splits, approvals and payment tracking for your deals."
      reason="The commission API is ready and these screens are the next release. Until then, commissions cannot be viewed or recorded here."
    />
  );
}
