import type { ReactNode } from 'react'
import { VendorSourceContext } from '@/features/onboarding/hooks'
import type { VendorSource } from '@/features/onboarding/source'
import type { VendorProfile } from '@/features/onboarding/types'

export const sampleVendor: VendorProfile = {
  id: 'v1', businessName: 'Qahwa House', category: 'Coffee', contactName: null, description: null, instagram: null, crNumber: null,
  logo: null, logoCutout: null, logoCutoutAuto: false, brandColours: [], photos: [], onboardedAt: '2026-11-01T08:00:00Z',
}

/** A vendor source with a finished profile, so tests can open vendor screens directly. */
export function stubVendorSource(profile: VendorProfile | null = sampleVendor): VendorSource {
  const fail = () => Promise.reject(new Error('not in this test'))
  return {
    myProfile: () => Promise.resolve(profile), saveProfile: fail, saveLogo: fail, removeLogo: fail, saveColours: fail, addPhoto: fail,
    removePhoto: fail, finishOnboarding: fail, documents: () => Promise.resolve([]), saveDocument: fail, removeDocument: fail,
  }
}

export function WithVendor({ children, profile }: { children: ReactNode; profile?: VendorProfile | null }) {
  return <VendorSourceContext.Provider value={stubVendorSource(profile)}>{children}</VendorSourceContext.Provider>
}
