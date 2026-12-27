import { Link } from "react-router-dom";

import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <EmptyState
      className="py-24"
      title="Page not found"
      description="The address may be mistyped, or the record may have been removed."
      action={
        <Button asChild>
          <Link to="/">Go to overview</Link>
        </Button>
      }
    />
  );
}
