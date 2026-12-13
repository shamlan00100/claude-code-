import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '@/app/router'
import { AuthProvider } from '@/features/auth/AuthProvider'
import type { AuthAdapter } from '@/features/auth/types'
import { demoStore, resetDemoStore } from '@/features/floor-plan/data/demo'
import { WithVendor } from '@/test/vendor'
import { demoInvoiceSource } from './demo-source'
import { InvoiceSourceContext } from './hooks'
import type { InvoiceSource } from './source'

const WINTER = '22000000-0000-4000-8000-000000000001'
const user = (roles: ('organizer' | 'vendor')[]): AuthAdapter => ({
  name: 'supabase', getSession: async () => ({ userId: 'u1', phone: '+97336000000', email: 'owner@example.com' }), onChange: () => () => {},
  sendCode: async () => {}, verifyCode: async () => {}, signOut: async () => {}, getRoles: async () => roles,
})

function renderAt(path: string, opts: { roles?: ('organizer' | 'vendor')[]; source?: InvoiceSource } = {}) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider adapter={user(opts.roles ?? ['organizer'])}>
      <WithVendor>
        <InvoiceSourceContext.Provider value={opts.source ?? demoInvoiceSource}>
          <RouterProvider router={router} />
        </InvoiceSourceContext.Provider>
      </WithVendor>
    </AuthProvider>,
  )
  return router
}

const byNumber = async (n: string) => (await demoInvoiceSource.orgInvoices()).find((i) => i.number === n)!
const eventOf = (name: string) => demoStore.all().find((e) => e.plan.event.name === name)!

beforeEach(() => {
  localStorage.clear()
  resetDemoStore()
})

describe('organizer invoices', () => {
  it('reports totals and lists every invoice, newest first', async () => {
    const u = userEvent.setup()
    renderAt('/org/invoices')
    expect(await screen.findByRole('heading', { name: 'Invoices', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText('Invoiced')).toBeInTheDocument()
    for (const label of ['Collected', 'Outstanding', 'Overdue']) expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('row')).toHaveLength(49)
    await u.type(screen.getByLabelText('Search'), 'lam-00047')
    expect(screen.getAllByRole('row')).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'LAM-00047' })).toBeInTheDocument()
  })

  it('records a payment: the deposit is paid, the booth confirmed and the balance issued', async () => {
    const u = userEvent.setup()
    const deposit = await byNumber('LAM-00047')
    renderAt(`/org/invoices/${deposit.id}`)
    const doc = await screen.findByRole('article', { name: 'Invoice LAM-00047' })
    expect(within(doc).getByText('Tax invoice')).toBeInTheDocument()
    expect(within(doc).getByText('Karak Corner')).toBeInTheDocument()
    expect(within(doc).getByText('Lamah Events')).toBeInTheDocument()

    await u.click(screen.getByRole('button', { name: 'Record payment' }))
    const amount = screen.getByLabelText('Amount (BHD)')
    expect(amount).toHaveValue('29.700')
    await u.clear(amount)
    await u.type(amount, '40')
    await u.tab()
    expect(screen.getByText('That is more than is due.')).toBeInTheDocument()
    await u.clear(amount)
    await u.type(amount, '29.7')
    await u.type(screen.getByLabelText('Reference'), 'NBB-77')
    await u.click(within(screen.getByRole('form', { name: 'Record a payment' })).getByRole('button', { name: 'Record payment' }))

    expect(await screen.findByText('Paid in full and the booth is confirmed. Issued LAM-00049. The vendor has been sent a receipt.', undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: 'Invoice LAM-00047' })).getByText(/NBB-77/)).toBeInTheDocument()
    const award = eventOf('Lamah Spring Bazaar').desk!.awards.find((a) => a.id === deposit.awardId)!
    expect(award.status).toBe('confirmed')
    const balance = await byNumber('LAM-00049')
    expect(balance).toMatchObject({ kind: 'balance', status: 'open', awardId: deposit.awardId })
    expect(balance.subtotalFils + deposit.subtotalFils).toBe(eventOf('Lamah Spring Bazaar').plan.booths.find((b) => b.id === deposit.boothId)!.priceFils)
  })

  it('credits a booth: every invoice of it is credited and the booth opens again', async () => {
    const u = userEvent.setup()
    const balance = await byNumber('LAM-00004')
    renderAt(`/org/invoices/${balance.id}`)
    await u.click(await screen.findByRole('button', { name: 'Issue credit note' }))
    const form = screen.getByRole('form', { name: 'Credit LAM-00004' })
    expect(within(form).getByText(/This cancels the booth/)).toBeInTheDocument()
    expect(within(form).getByText('These invoices for the same booth are credited too: LAM-00003.')).toBeInTheDocument()
    await u.click(within(form).getByRole('button', { name: 'Credit LAM-00004' }))
    expect(screen.getByText('Say why the invoice is credited.')).toBeInTheDocument()
    await u.type(within(form).getByLabelText('Reason (shown on the credit note)'), 'Vendor withdrew')
    await u.click(within(form).getByRole('button', { name: 'Credit LAM-00004' }))
    expect(await screen.findByText(/Issued LAM-00049, LAM-00050\. Refund due: 39\.600 BHD\./, undefined, { timeout: 4000 })).toBeInTheDocument()

    const winter = demoStore.get(WINTER)!
    expect(winter.plan.booths.find((b) => b.id === balance.boothId)!.status).toBe('open')
    expect(winter.desk!.awards.find((a) => a.id === balance.awardId)!.status).toBe('cancelled')
    const note = await byNumber('LAM-00050')
    expect(note).toMatchObject({ kind: 'credit_note', creditsInvoiceId: balance.id, totalFils: -balance.totalFils, note: 'Vendor withdrew' })
    expect((await byNumber('LAM-00003')).status).toBe('credited')
  })

  it('keeps the prefix once invoices exist and saves the rest', async () => {
    const u = userEvent.setup()
    renderAt('/org/settings')
    expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeInTheDocument()
    expect(screen.getByLabelText('Invoice prefix')).toHaveAttribute('readonly')
    const email = screen.getByLabelText('Billing email')
    await u.clear(email)
    await u.type(email, 'not-an-email')
    await u.tab()
    expect(screen.getByText('Enter an email address like billing@example.com.')).toBeInTheDocument()
    await u.clear(email)
    await u.type(email, 'accounts@lamah.example')
    await u.click(screen.getByRole('radio', { name: 'Off' }))
    await u.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument()
    const s = await demoInvoiceSource.orgSettings()
    expect(s).toMatchObject({ email: 'accounts@lamah.example', paymentsMode: 'off', invoicePrefix: 'LAM', prefixLocked: true })
  })
})

describe('vendor invoices', () => {
  // The vendor sees Karak Corner's invoices (the sample vendor of this test).
  const karak: InvoiceSource = {
    ...demoInvoiceSource,
    myInvoices: async () => (await demoInvoiceSource.orgInvoices()).filter((i) => i.parties.buyer.name === 'Karak Corner'),
  }

  it('pays a deposit in test mode, confirming the booth', async () => {
    const u = userEvent.setup()
    renderAt('/v/invoices', { roles: ['vendor'], source: karak })
    expect(await screen.findByText('29.700 BHD to pay')).toBeInTheDocument()
    await u.click(screen.getByRole('link', { name: /Deposit · LAM-00047/ }))
    await u.click(await screen.findByRole('button', { name: 'Pay 29.700 BHD' }))
    expect(await screen.findByText('Paid. Your booth is confirmed. Receipt for LAM-00047 is below and has been sent to you.', undefined, { timeout: 4000 })).toBeInTheDocument()
    const doc = screen.getByRole('article', { name: 'Invoice LAM-00047' })
    expect(within(doc).getByText(/test payment/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay / })).not.toBeInTheDocument()
  })

  it('explains how to pay when the organizer has payments off', async () => {
    await demoInvoiceSource.saveOrgSettings((await demoInvoiceSource.orgSettings())!.id, { paymentsMode: 'off' })
    const deposit = await byNumber('LAM-00047')
    renderAt(`/v/invoices/${deposit.id}`, { roles: ['vendor'], source: karak })
    expect(await screen.findByText(/Pay by bank transfer to the account on the invoice/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay / })).not.toBeInTheDocument()
  })
})
