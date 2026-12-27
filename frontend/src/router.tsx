import { createBrowserRouter } from "react-router-dom";

import { RouteError } from "@/components/common/RouteError";
import { GuestRoute, ProtectedRoute } from "@/components/common/RouteGuards";
import { AppLayout } from "@/layouts/AppLayout";
import { AuthLayout } from "@/layouts/AuthLayout";
import { LoginPage } from "@/pages/auth/LoginPage";
import { RegisterPage } from "@/pages/auth/RegisterPage";
import {
  AnalyticsPage,
  CallDetailPage,
  CallsPage,
  CustomerDetailPage,
  CustomersPage,
  DisputesPage,
  HandoffsPage,
  InvoiceDetailPage,
  InvoicesPage,
  OverviewPage,
  PromisesPage,
  SettingsPage,
  VoiceAgentPage,
} from "@/pages/lazyPages";
import { NotFoundPage } from "@/pages/NotFoundPage";

export const router = createBrowserRouter([
  {
    element: <GuestRoute />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: "/login", element: <LoginPage /> },
          { path: "/register", element: <RegisterPage /> },
        ],
      },
    ],
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          {
            errorElement: <RouteError />,
            children: [
              { path: "/", element: <OverviewPage /> },
              { path: "/customers", element: <CustomersPage /> },
              { path: "/customers/:customerId", element: <CustomerDetailPage /> },
              { path: "/invoices", element: <InvoicesPage /> },
              { path: "/invoices/:invoiceId", element: <InvoiceDetailPage /> },
              { path: "/voice-agent", element: <VoiceAgentPage /> },
              { path: "/promises", element: <PromisesPage /> },
              { path: "/disputes", element: <DisputesPage /> },
              { path: "/handoffs", element: <HandoffsPage /> },
              { path: "/calls", element: <CallsPage /> },
              { path: "/calls/:conversationId", element: <CallDetailPage /> },
              { path: "/analytics", element: <AnalyticsPage /> },
              { path: "/settings", element: <SettingsPage /> },
              { path: "*", element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);
