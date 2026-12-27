import { Badge, type BadgeTone } from "@/components/ui/badge";
import {
  CALL_OUTCOME_LABELS,
  COLLECTION_STATUS_LABELS,
  CONVERSATION_STATUS_LABELS,
  DISPUTE_STATUS_LABELS,
  FOLLOW_UP_STATUS_LABELS,
  HANDOFF_STATUS_LABELS,
  humanize,
  INVOICE_STATUS_LABELS,
  PROMISE_STATUS_LABELS,
  TOOL_STATUS_LABELS,
} from "@/utils/labels";

interface StatusStyle {
  labels: Record<string, string>;
  tones: Record<string, BadgeTone>;
}

// Colour carries state only: amber needs attention, red is contested or failed,
// green is settled, grey is inactive. Everything else stays neutral.
const STYLES = {
  invoice: {
    labels: INVOICE_STATUS_LABELS,
    tones: { draft: "muted", cancelled: "muted", paid: "success", overdue: "warning", disputed: "danger" },
  },
  collection: {
    labels: COLLECTION_STATUS_LABELS,
    tones: { none: "muted", in_dispute: "danger", handed_off: "warning" },
  },
  promise: {
    labels: PROMISE_STATUS_LABELS,
    tones: { kept: "success", broken: "danger", cancelled: "muted" },
  },
  dispute: {
    labels: DISPUTE_STATUS_LABELS,
    tones: { open: "danger", under_review: "warning", resolved: "success", rejected: "muted" },
  },
  followUp: {
    labels: FOLLOW_UP_STATUS_LABELS,
    tones: { due: "warning", completed: "success", cancelled: "muted" },
  },
  handoff: {
    labels: HANDOFF_STATUS_LABELS,
    tones: { open: "warning", resolved: "success" },
  },
  conversation: {
    labels: CONVERSATION_STATUS_LABELS,
    tones: { completed: "success", failed: "danger", abandoned: "muted" },
  },
  outcome: {
    labels: CALL_OUTCOME_LABELS,
    tones: {
      payment_promised: "success",
      dispute_raised: "danger",
      handed_off: "warning",
      do_not_contact: "muted",
      verification_failed: "warning",
      technical_failure: "danger",
    },
  },
  tool: {
    labels: TOOL_STATUS_LABELS,
    tones: { success: "success", validation_error: "warning", denied: "warning", not_found: "muted", error: "danger" },
  },
} satisfies Record<string, StatusStyle>;

interface StatusBadgeProps {
  type: keyof typeof STYLES;
  status: string;
}

export function StatusBadge({ type, status }: StatusBadgeProps) {
  const style: StatusStyle = STYLES[type];
  return <Badge tone={style.tones[status] ?? "neutral"}>{style.labels[status] ?? humanize(status)}</Badge>;
}
