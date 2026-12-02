import { RequireAuth } from "@/features/auth/components/RequireAuth";
import { StaffReceiptsPage } from "@/features/orders/components/StaffReceiptsPage";

export default function ReceiptsPage() {
  return (
    <RequireAuth>
      <StaffReceiptsPage />
    </RequireAuth>
  );
}
