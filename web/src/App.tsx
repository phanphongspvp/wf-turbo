import { useEffect } from 'react';
import { App as AntApp, ConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { setUnauthorizedHandler } from './api/client';
import { RequireAuth } from './auth/RequireAuth';
import { tokenStore } from './auth/token';
import { AppLayout } from './components/AppLayout';
import { DashboardPage } from './pages/DashboardPage';
import { ExecutionDetailPage } from './pages/ExecutionDetailPage';
import { LoginPage } from './pages/LoginPage';
import { SecretsPage } from './pages/SecretsPage';
import { WorkflowDetailPage } from './pages/WorkflowDetailPage';
import { WorkflowEditorPage } from './pages/WorkflowEditorPage';
import { WorkflowsPage } from './pages/WorkflowsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

export function App() {
  useEffect(() => {
    setUnauthorizedHandler(() => {
      tokenStore.clear();
      window.location.assign('/login');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  return (
    <ConfigProvider locale={viVN}>
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                element={
                  <RequireAuth>
                    <AppLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/workflows" element={<WorkflowsPage />} />
                <Route path="/workflows/new" element={<WorkflowEditorPage />} />
                <Route path="/workflows/:id" element={<WorkflowDetailPage />} />
                <Route path="/workflows/:id/edit" element={<WorkflowEditorPage />} />
                <Route path="/executions/:id" element={<ExecutionDetailPage />} />
                <Route path="/secrets" element={<SecretsPage />} />
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  );
}
