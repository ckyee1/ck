import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './auth/AuthContext'
import './styles/bundle.css'
import './styles/app.css'

// Error tracking is off unless VITE_SENTRY_DSN is set. No breadcrumbs: request URLs and console text can hold customer data.
const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined
if (dsn) import('@sentry/browser').then((S) => S.init({ dsn, beforeBreadcrumb: () => null, environment: import.meta.env.MODE }))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
