import "@mantine/core/styles.css";
import "@mantine/spotlight/styles.css";
import "@mantine/notifications/styles.css";
import '@mantine/dates/styles.css';
import "@/styles/a11y-overrides.css";

import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import { mantineCssResolver, theme } from "@/theme";
import { LibredocMantineProvider } from "@/libredoc/theme/mantine-provider.tsx";
import { BrowserRouter } from "react-router-dom";
import { ModalsProvider } from "@mantine/modals";
import { Notifications } from "@mantine/notifications";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import "./i18n";
import { installChunkLoadRecovery } from "@/lib/chunk-load-recovery.ts";
import { AppErrorBoundary } from "@/components/ui/app-error-boundary.tsx";
import { DatesLocaleProvider } from "@/components/dates-locale-provider";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      retry: false,
      staleTime: 5 * 60 * 1000,
    },
  },
});

installChunkLoadRecovery();

const container = document.getElementById("root") as HTMLElement;
const root = (container as any).__reactRoot ??= ReactDOM.createRoot(container);

root.render(
  <BrowserRouter>
    <LibredocMantineProvider theme={theme} cssVariablesResolver={mantineCssResolver}>
      <DatesLocaleProvider>
        <ModalsProvider>
          <QueryClientProvider client={queryClient}>
            <Notifications position="bottom-center" limit={3} zIndex={10000} />
            <HelmetProvider>
              <AppErrorBoundary>
                <App />
              </AppErrorBoundary>
            </HelmetProvider>
          </QueryClientProvider>
        </ModalsProvider>
      </DatesLocaleProvider>
    </LibredocMantineProvider>
  </BrowserRouter>,
);
