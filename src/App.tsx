import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { AppLayout } from './components/layout/AppLayout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { AuditLogPage } from './pages/AuditLog';
import { BranchManagement } from './pages/BranchManagement';
import { DailyReports } from './pages/DailyReports';
import { Dashboard } from './pages/Dashboard';
import { EmployeeManagement } from './pages/EmployeeManagement';
import { FinancialAnalysis } from './pages/FinancialAnalysis';
import { Login } from './pages/Login';
import { MonthlyReports } from './pages/MonthlyReports';
import { ReportDetail } from './pages/ReportDetail';
import { SettingsPage } from './pages/Settings';
import { SubmitReport } from './pages/SubmitReport';

function RoleHomeRedirect() {
  const { profile, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7F5]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#123D2C] border-t-transparent" />
      </div>
    );
  }
  if (!profile) return <Navigate to="/login" replace />;
  return <Navigate to={profile.role === 'employee' ? '/submit-report' : '/dashboard'} replace />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/branch" element={<Login portal="branch" />} />
              <Route path="/branch-login" element={<Login portal="branch" />} />
              <Route path="/" element={<RoleHomeRedirect />} />

              <Route
                element={
                  <ProtectedRoute allowedRoles={['admin', 'branch', 'employee']}>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={['admin', 'branch']}>
                      <Dashboard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <ProtectedRoute allowedRoles={['admin', 'branch']}>
                      <DailyReports />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/:reportId"
                  element={
                    <ProtectedRoute allowedRoles={['admin', 'branch', 'employee']}>
                      <ReportDetail />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/submit-report"
                  element={
                    <ProtectedRoute allowedRoles={['admin', 'branch', 'employee']}>
                      <SubmitReport />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/branches"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <BranchManagement />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/employees"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <EmployeeManagement />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/monthly-reports"
                  element={
                    <ProtectedRoute allowedRoles={['admin', 'branch']}>
                      <MonthlyReports />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/analytics"
                  element={
                    <ProtectedRoute allowedRoles={['admin', 'branch']}>
                      <FinancialAnalysis />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/audit-log"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AuditLogPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
              </Route>

              <Route path="*" element={<RoleHomeRedirect />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
