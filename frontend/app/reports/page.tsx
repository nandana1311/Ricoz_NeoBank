import { ModuleUnavailable } from "@/components/module-unavailable";
import { PERMISSIONS } from "@/lib/permissions.mjs";

export default function Page() {
  return (
    <ModuleUnavailable
      area="Reports"
      permission={PERMISSIONS.REPORTS_VIEW}
      summary="Pipeline, commission and cash-flow reports with CSV export."
      reason="Reporting and export endpoints are not available in the backend yet."
    />
  );
}
