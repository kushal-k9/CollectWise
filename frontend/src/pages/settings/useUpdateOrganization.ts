import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { useAuth } from "@/hooks/useAuth";
import { organizationService } from "@/services/organization";

/** Saves organization settings and updates the signed-in session, which the sidebar and money formatting read. */
export function useUpdateOrganization() {
  const { setOrganization } = useAuth();
  return useMutation({
    mutationFn: organizationService.update,
    onSuccess: (organization) => {
      setOrganization(organization);
      toast.success("Settings saved");
    },
  });
}
