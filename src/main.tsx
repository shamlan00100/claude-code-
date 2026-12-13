import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import '@/styles/index.css'
import '@/i18n'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { router } from '@/app/router'
import { applyTheme } from '@/lib/theme'

applyTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
)
