import { ModuleUnavailable } from "@/components/module-unavailable";
import { PERMISSIONS } from "@/lib/permissions.mjs";

export default function Page() {
  return (
    <ModuleUnavailable
      area="Documents"
      permission={PERMISSIONS.DOCUMENTS_VIEW}
      summary="Agreements, receipts and invoices attached to deals and payments."
      reason="Document uploads need a storage provider and backend endpoints, which are not set up yet."
    />
  );
}
