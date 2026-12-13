import { createBrowserRouter, createMemoryRouter, Navigate, Outlet, type RouteObject } from 'react-router-dom'
import { IS_PREVIEW } from '@/features/auth/adapters'
import { LandingPage } from './LandingPage'
import { DesignPage } from './DesignPage'
import { SignInPage } from '@/features/auth/SignInPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { OrgShell } from '@/features/org/OrgShell'
import { VendorShell } from '@/features/vendor/VendorShell'
import { OrgInvoicePage, OrgInvoicesPage, VendorInvoicePage, VendorInvoicesPage } from '@/features/invoices/pages'
import { OrgSettingsPage } from '@/features/invoices/SettingsPage'
import { AwardDeskEventsPage, AwardDeskPage } from '@/features/award-desk/pages'
import { RequireVendorProfile, VendorProfileProvider } from '@/features/onboarding/hooks'
import { OnboardingPage } from '@/features/onboarding/OnboardingPage'
import { VendorProfilePage } from '@/features/onboarding/ProfilePage'
import { NewEventPage } from '@/features/event-setup/NewEventPage'
import { PublicEventPage } from '@/features/event-setup/PublicEventPage'
import { SetupWizardPage } from '@/features/event-setup/SetupWizard'
import { OrgEventPlanPage, OrgEventsPage, OrgFloorPlansPage, OrgPlanEditorPage, VendorEventsPage } from '@/features/floor-plan/pages'
import { DesignerPage } from '@/features/booth-designer/DesignerPage'
import { InvitePage, MyRequestsPage, RequestPage, VendorEventPlanPage } from '@/features/booking/pages'

export const routes: RouteObject[] = [
  { path: '/', element: <LandingPage /> },
  { path: '/design', element: <DesignPage /> },
  { path: '/e/:org/:event', element: <PublicEventPage /> },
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
      { path: 'events/new', element: <NewEventPage /> },
      { path: 'events/:id/setup/:step?', element: <SetupWizardPage /> },
      { path: 'events/:id/plan', element: <OrgEventPlanPage /> },
      { path: 'events/:id/plan/edit', element: <OrgPlanEditorPage /> },
      { path: 'floor-plans', element: <OrgFloorPlansPage /> },
      { path: 'award-desk', element: <AwardDeskEventsPage /> },
      { path: 'events/:id/awards', element: <AwardDeskPage /> },
      { path: 'invoices', element: <OrgInvoicesPage /> },
      { path: 'invoices/:id', element: <OrgInvoicePage /> },
      { path: 'settings', element: <OrgSettingsPage /> },
    ],
  },
  {
    path: '/v',
    element: (
      <RequireAuth area="v">
        <VendorProfileProvider>
          <Outlet />
        </VendorProfileProvider>
      </RequireAuth>
    ),
    children: [
      { path: 'welcome', element: <OnboardingPage /> },
      {
        element: (
          <RequireVendorProfile>
            <VendorShell />
          </RequireVendorProfile>
        ),
        children: [
          { index: true, element: <VendorEventsPage /> },
          { path: 'events/:org/:event', element: <VendorEventPlanPage /> },
          { path: 'events/:org/:event/request', element: <RequestPage /> },
          { path: 'invite/:token', element: <InvitePage /> },
          { path: 'requests', element: <MyRequestsPage /> },
          { path: 'design/:org/:event/:booth', element: <DesignerPage /> },
          { path: 'invoices', element: <VendorInvoicesPage /> },
          { path: 'invoices/:id', element: <VendorInvoicePage /> },
          { path: 'profile', element: <VendorProfilePage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]

// The hosted preview runs in a sandboxed frame without real paths, so it routes in memory.
export const router = IS_PREVIEW ? createMemoryRouter(routes) : createBrowserRouter(routes)
