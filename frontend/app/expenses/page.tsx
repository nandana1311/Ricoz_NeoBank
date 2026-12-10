import { ModuleUnavailable } from "@/components/module-unavailable";
import { PERMISSIONS } from "@/lib/permissions.mjs";

export default function Page() {
  return (
    <ModuleUnavailable
      area="Expenses"
      permission={PERMISSIONS.EXPENSES_VIEW}
      summary="Track marketing, travel and operating costs against your deals."
      reason="Expense tracking needs backend support that has not been built yet. No expense data is stored."
    />
  );
}
