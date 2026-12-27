import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { Card } from "@/components/ui/card";
import { useCurrentUser } from "@/hooks/useAuth";
import { useVoiceSession } from "@/hooks/useVoiceSession";
import { conversationsService } from "@/services/conversations";
import { customersService } from "@/services/customers";
import { errorMessage, isApiError } from "@/services/http";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { ConversationStarted, Customer, InvoiceListQuery } from "@/types/api";
import { toTimeInputValue } from "@/utils/dates";

import { CallScreen } from "./CallScreen";
import { ANY_INVOICE, CallSetupPanel } from "./CallSetupPanel";
import { ProviderList } from "./ProviderList";

/** How long to wait for the server to confirm a hang-up before ending the call over REST. */
const END_CONFIRMATION_TIMEOUT_MS = 5000;

interface ActiveCall {
  started: ConversationStarted;
  startedAt: number;
}

export function VoiceAgentPage() {
  const queryClient = useQueryClient();
  const { organization, can } = useCurrentUser();
  const [searchParams] = useSearchParams();
  const presetCustomerId = searchParams.get("customer_id");

  const voice = useVoiceSession();
  const { phase } = voice.state;
  const phaseRef = useRef(phase);
  const endTimerRef = useRef<number | undefined>(undefined);

  const [pickedCustomer, setPickedCustomer] = useState<Customer | null>(null);
  const [invoiceId, setInvoiceId] = useState(searchParams.get("invoice_id") ?? ANY_INVOICE);
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [confirmingOverride, setConfirmingOverride] = useState(false);
  const [endRequested, setEndRequested] = useState(false);

  // Arriving from a customer or invoice page preselects that customer.
  const presetCustomer = useQuery({
    queryKey: queryKeys.customers.detail(presetCustomerId ?? ""),
    queryFn: () => customersService.get(presetCustomerId ?? ""),
    enabled: presetCustomerId !== null && pickedCustomer === null,
  });
  const customer = pickedCustomer ?? presetCustomer.data ?? null;

  const overdueQuery: InvoiceListQuery = { customer_id: customer?.id, overdue: true, page: 1, page_size: 50 };
  const overdueInvoices = useQuery({
    queryKey: queryKeys.invoices.list(overdueQuery),
    queryFn: () => invoicesService.list(overdueQuery),
    enabled: customer !== null,
  });

  const start = useMutation({
    mutationFn: (overrideCallingHours: boolean) => {
      if (!customer) throw new Error("Select a customer first.");
      return conversationsService.start({
        customer_id: customer.id,
        invoice_id: invoiceId === ANY_INVOICE ? null : invoiceId,
        override_calling_hours: overrideCallingHours,
      });
    },
    onSuccess: (started) => {
      setConfirmingOverride(false);
      setCall({ started, startedAt: Date.now() });
      voice.start(started.conversation.id, started.ticket);
    },
    onError: (error) => {
      if (isApiError(error, "outside_calling_hours") && can("override_calling_hours")) setConfirmingOverride(true);
    },
  });

  const endOverRest = useMutation({
    mutationFn: (conversationId: string) => conversationsService.end(conversationId),
    onSuccess: (conversation) => voice.markEnded(conversation.outcome, conversation.summary),
    onError: (error) => {
      setEndRequested(false);
      toast.error(errorMessage(error));
    },
  });

  useEffect(() => {
    phaseRef.current = phase;
    if (phase !== "ended") return;
    window.clearTimeout(endTimerRef.current);
    // A call can create promises, disputes, follow-ups and handoffs.
    for (const queryKey of [
      queryKeys.conversations.all,
      queryKeys.handoffs.all,
      queryKeys.promises.all,
      queryKeys.disputes.all,
      queryKeys.followUps.all,
      queryKeys.invoices.all,
      queryKeys.customers.all,
      queryKeys.dashboard.all,
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [phase, queryClient]);

  useEffect(() => () => window.clearTimeout(endTimerRef.current), []);

  const endCall = () => {
    if (!call) return;
    const conversationId = call.started.conversation.id;
    setEndRequested(true);
    if (!voice.requestEnd()) {
      endOverRest.mutate(conversationId);
      return;
    }
    window.clearTimeout(endTimerRef.current);
    endTimerRef.current = window.setTimeout(() => {
      if (phaseRef.current !== "ended") endOverRest.mutate(conversationId);
    }, END_CONFIRMATION_TIMEOUT_MS);
  };

  const newCall = () => {
    voice.reset();
    start.reset();
    setCall(null);
    setEndRequested(false);
  };

  const locked = call !== null && phase !== "ended";
  const overrideDenied = isApiError(start.error, "outside_calling_hours") && can("override_calling_hours");

  return (
    <>
      <PageHeader
        title="AI Voice Agent"
        description="Call a customer about overdue invoices from the browser. You speak as the customer; the agent responds."
      />

      <div className="grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
        <Card>
          <CallSetupPanel
            customer={customer}
            onCustomerChange={(next) => {
              setPickedCustomer(next);
              setInvoiceId(ANY_INVOICE);
              start.reset();
            }}
            invoiceId={invoiceId}
            onInvoiceChange={setInvoiceId}
            overdueInvoices={overdueInvoices}
            locked={locked}
            onStart={() => start.mutate(false)}
            isStarting={start.isPending}
            startError={overrideDenied ? null : start.error}
          />
          {call ? (
            <div className="border-t border-zinc-200 p-4">
              <ProviderList providers={call.started.providers} />
            </div>
          ) : (
            <p className="border-t border-zinc-200 p-4 text-xs leading-relaxed text-zinc-500">
              Calls are allowed {toTimeInputValue(organization.calling_hours_start)}–
              {toTimeInputValue(organization.calling_hours_end)} ({organization.timezone.replaceAll("_", " ")}). The agent
              opens every call with: “{organization.ai_disclosure_text.replace("{business}", organization.name)}”
            </p>
          )}
        </Card>

        <Card className="h-[calc(100dvh-11rem)] min-h-[32rem] overflow-hidden">
          {call ? (
            <CallScreen
              key={call.started.conversation.id}
              conversation={call.started.conversation}
              startedAt={call.startedAt}
              voice={voice}
              onEnd={endCall}
              isEnding={endRequested}
              onNewCall={newCall}
            />
          ) : (
            <EmptyState
              className="h-full justify-center"
              title="No call in progress"
              description="Select a customer and start the call. The transcript, call controls and timings appear here."
            />
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirmingOverride}
        onOpenChange={setConfirmingOverride}
        title="Outside calling hours"
        description={
          <>
            {start.error ? errorMessage(start.error) : null} Calling hours are set in Settings. You can place this call
            anyway.
          </>
        }
        confirmLabel="Call anyway"
        isPending={start.isPending}
        onConfirm={() => start.mutate(true)}
      />
    </>
  );
}
