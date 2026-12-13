import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom'
import { LandingPage } from './LandingPage'
import { SignInPage } from '@/features/auth/SignInPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { OrgShell } from '@/features/org/OrgShell'
import { VendorShell } from '@/features/vendor/VendorShell'
import { OrgAwardDeskPage, OrgEventsPage, OrgFloorPlansPage, OrgInvoicesPage, OrgSettingsPage } from '@/features/org/pages'
import { VendorEventsPage, VendorInvoicesPage, VendorProfilePage, VendorRequestsPage } from '@/features/vendor/pages'

export const routes: RouteObject[] = [
  { path: '/', element: <LandingPage /> },
  { path: '/org/sign-in', element: <SignInPage area="org" /> },
  { path: '/v/sign-in', element: <SignInPage area="v" /> },
  {
    path: '/org',
    element: (
      <RequireAuth area="org">
        <OrgShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <OrgEventsPage /> },
      { path: 'floor-plans', element: <OrgFloorPlansPage /> },
      { path: 'award-desk', element: <OrgAwardDeskPage /> },
      { path: 'invoices', element: <OrgInvoicesPage /> },
      { path: 'settings', element: <OrgSettingsPage /> },
    ],
  },
  {
    path: '/v',
    element: (
      <RequireAuth area="v">
        <VendorShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <VendorEventsPage /> },
      { path: 'requests', element: <VendorRequestsPage /> },
      { path: 'invoices', element: <VendorInvoicesPage /> },
      { path: 'profile', element: <VendorProfilePage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]

export const router = createBrowserRouter(routes)
