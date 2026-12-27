import { lazy } from "react";

/** Each screen is its own chunk, so charts and the call screen load only when opened. */
export const OverviewPage = lazy(() => import("./overview/OverviewPage").then((m) => ({ default: m.OverviewPage })));
export const CustomersPage = lazy(() => import("./customers/CustomersPage").then((m) => ({ default: m.CustomersPage })));
export const CustomerDetailPage = lazy(() =>
  import("./customers/CustomerDetailPage").then((m) => ({ default: m.CustomerDetailPage })),
);
export const InvoicesPage = lazy(() => import("./invoices/InvoicesPage").then((m) => ({ default: m.InvoicesPage })));
export const InvoiceDetailPage = lazy(() =>
  import("./invoices/InvoiceDetailPage").then((m) => ({ default: m.InvoiceDetailPage })),
);
export const VoiceAgentPage = lazy(() =>
  import("./voice-agent/VoiceAgentPage").then((m) => ({ default: m.VoiceAgentPage })),
);
export const PromisesPage = lazy(() => import("./promises/PromisesPage").then((m) => ({ default: m.PromisesPage })));
export const DisputesPage = lazy(() => import("./disputes/DisputesPage").then((m) => ({ default: m.DisputesPage })));
export const HandoffsPage = lazy(() => import("./handoffs/HandoffsPage").then((m) => ({ default: m.HandoffsPage })));
export const CallsPage = lazy(() => import("./calls/CallsPage").then((m) => ({ default: m.CallsPage })));
export const CallDetailPage = lazy(() => import("./calls/CallDetailPage").then((m) => ({ default: m.CallDetailPage })));
export const AnalyticsPage = lazy(() => import("./analytics/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })));
export const SettingsPage = lazy(() => import("./settings/SettingsPage").then((m) => ({ default: m.SettingsPage })));
