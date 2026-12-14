import { PRICING_VISIBLE } from '@/lib/features'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore } from './store'
import { useEffect, useState, Suspense } from 'react'
import { AutoUpdateToast } from './components/AutoUpdateToast'
import CookieBanner from './components/CookieBanner'
import ErrorBoundary from './components/ErrorBoundary'
import { supabase } from './lib/supabase'
import { lazyWithReload } from './lib/lazyWithReload'
import { SECTOR_ROUTES } from './lib/sectors'
import { reloadOnceForChunkError } from './lib/chunkReload'

// Critical pages - loaded immediately (small, first-screen)
import LandingPage from './pages/LandingPage'
import TenantSelector from './pages/TenantSelector'
import AdminLogin from './pages/admin/AdminLogin'

// Lazy-loaded pages - loaded on demand (reduces initial bundle)
const ClientCard = lazyWithReload(() => import('./pages/client/ClientCard'))
const ClientWallet = lazyWithReload(() => import('./pages/client/ClientWallet'))
const UserDashboard = lazyWithReload(() => import('./pages/client/UserDashboard'))
const RecoveryPage = lazyWithReload(() => import('./pages/client/RecoveryPage'))
const AdminDashboard = lazyWithReload(() => import('./pages/admin/AdminDashboard'))
const AdminScanner = lazyWithReload(() => import('./pages/admin/AdminScanner'))
const AdminReports = lazyWithReload(() => import('./pages/admin/AdminReports'))
const AdminRewards = lazyWithReload(() => import('./pages/admin/AdminRewards'))
const AdminSettings = lazyWithReload(() => import('./pages/admin/AdminSettings'))
const AdminProducts = lazyWithReload(() => import('./pages/admin/AdminProducts'))
const SuperAdminDashboard = lazyWithReload(() => import('./pages/admin/SuperAdminDashboard'))
const PrivacyPolicy = lazyWithReload(() => import('./pages/PrivacyPolicy'))
const CookiePolicy = lazyWithReload(() => import('./pages/CookiePolicy'))
const TermsOfService = lazyWithReload(() => import('./pages/TermsOfService'))
const RefundPolicy = lazyWithReload(() => import('./pages/RefundPolicy'))
const AcceptableUsePolicy = lazyWithReload(() => import('./pages/AcceptableUsePolicy'))
const ContactPage = lazyWithReload(() => import('./pages/ContactPage'))
const SectorPage = lazyWithReload(() => import('./pages/SectorPage'))
const BusinessSignup = lazyWithReload(() => import('./pages/BusinessSignup'))
const BusinessTerms = lazyWithReload(() => import('./pages/BusinessTerms'))

// Loading fallback component
function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: '#0b0907' }}>
      <div className="text-center">
        <div
          className="w-16 h-16 mx-auto mb-4 border-4 rounded-full animate-spin"
          style={{ borderColor: 'rgba(255,177,42,0.25)', borderTopColor: '#ffb12a' }}
        ></div>
        <p className="text-lg font-semibold" style={{ color: '#f7f0e6' }}>Loading...</p>
      </div>
    </div>
  )
}

function App() {
  const { session, role, setAuth, clearAuth } = useAuthStore()
  const [isConfigured, setIsConfigured] = useState(true)
  // A 'staff' admin is restricted to QR scanning only; every other admin
  // route bounces back to /admin/scan instead of rendering.
  const isStaffOnly = role === 'staff'
  const requireOwner = (element: JSX.Element) =>
    !session ? <Navigate to="/admin/login" /> : isStaffOnly ? <Navigate to="/admin/scan" /> : element

  useEffect(() => {
    // Check if Supabase is configured
    const url = import.meta.env.VITE_SUPABASE_URL || ''
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
    setIsConfigured(!!(url && key && !url.includes('placeholder')))
    // Signal prerenderer that app has mounted
    document.dispatchEvent(new Event('app-prerender-ready'))

    // Vite's own dynamic-import() runtime fires this when a preload/import
    // fails (belt-and-braces alongside lazyWithReload's per-route catch).
    const handlePreloadError = () => { reloadOnceForChunkError() }
    window.addEventListener('vite:preloadError', handlePreloadError)
    return () => window.removeEventListener('vite:preloadError', handlePreloadError)
  }, [])

  // Auto-refresh session management
  useEffect(() => {
    // Get initial session
    supabase.auth.getSession()

    // Listen for auth changes (including automatic token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      // Only handle TOKEN_REFRESHED - let AdminLogin handle SIGNED_IN
      if (event === 'TOKEN_REFRESHED') {
        if (session) {
          try {
            const result = await Promise.race([
              supabase.from('admins').select('tenant_id, role').eq('user_id', session.user.id).eq('active', true).single(),
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000))
            ]) as any
            const admin = result?.data
            if (admin) {
              setAuth(session.user, session, admin.tenant_id, admin.role)
            }
          } catch {
            // Token refreshed but admin fetch timed out - not critical
          }
        }
      } else if (event === 'SIGNED_OUT') {
        clearAuth()
      }
    })

    // Handle tab visibility changes - refresh session when tab becomes visible
    let lastVisibilityChange = Date.now()
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'hidden') {
        lastVisibilityChange = Date.now()
        return
      }

      if (document.visibilityState === 'visible') {
        const timeSinceLastChange = Date.now() - lastVisibilityChange
        
        // If tab was hidden for more than 5 minutes, force session refresh
        if (timeSinceLastChange > 5 * 60 * 1000) {
          try {
            const { data: { session } } = await Promise.race([
              supabase.auth.getSession(),
              new Promise((_, reject) => 
                setTimeout(() => reject(new Error('Session check timeout')), 5000)
              )
            ]) as any
            
            if (session) {
              // Try to refresh the session
              await Promise.race([
                supabase.auth.refreshSession(),
                new Promise((_, reject) => 
                  setTimeout(() => reject(new Error('Refresh timeout')), 5000)
                )
              ]).catch(() => {
                // If refresh fails, sign out to force re-login
                supabase.auth.signOut()
                clearAuth()
              })
            }
          } catch {
            // On error, do nothing - let normal flow handle it
          }
        }
        
        lastVisibilityChange = Date.now()
      }
    }
    
    document.addEventListener('visibilitychange', handleVisibilityChange)

    // Cleanup subscription and listener
    return () => {
      subscription.unsubscribe()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [setAuth, clearAuth])

  // Show setup instructions if not configured
  if (!isConfigured) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-600 to-blue-600 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl p-8 max-w-2xl w-full">
          <div className="text-center mb-8">
            <h1 className="text-4xl font-bold text-gray-900 mb-2">🚀 LoyalCard</h1>
            <p className="text-gray-600">Piattaforma Loyalty Digitale</p>
          </div>

          <div className="bg-yellow-50 border-2 border-yellow-200 rounded-lg p-6 mb-6">
            <h2 className="text-xl font-bold text-yellow-900 mb-3">⚙️ Configurazione Richiesta</h2>
            <p className="text-yellow-800 mb-4">
              Prima di utilizzare LoyalCard, devi configurare Supabase.
            </p>
          </div>

          <div className="space-y-4">
            <div className="bg-gray-50 rounded-lg p-4">
              <h3 className="font-bold text-gray-900 mb-2">📝 Step 1: Crea progetto Supabase</h3>
              <ol className="list-decimal list-inside text-sm text-gray-700 space-y-1 ml-2">
                <li>Vai su <a href="https://supabase.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">supabase.com</a></li>
                <li>Crea un nuovo progetto (gratuito)</li>
                <li>Copia URL e Anon Key dal dashboard</li>
              </ol>
            </div>

            <div className="bg-gray-50 rounded-lg p-4">
              <h3 className="font-bold text-gray-900 mb-2">🗄️ Step 2: Setup Database</h3>
              <ol className="list-decimal list-inside text-sm text-gray-700 space-y-1 ml-2">
                <li>Nel Supabase Dashboard → SQL Editor</li>
                <li>Copia il contenuto di <code className="bg-gray-200 px-1 rounded">supabase/migrations/20260126_initial_schema.sql</code></li>
                <li>Esegui la query</li>
                <li>(Opzionale) Esegui anche <code className="bg-gray-200 px-1 rounded">supabase/seed.sql</code> per dati demo</li>
              </ol>
            </div>

            <div className="bg-gray-50 rounded-lg p-4">
              <h3 className="font-bold text-gray-900 mb-2">🔧 Step 3: Configura Frontend</h3>
              <p className="text-sm text-gray-700 mb-2">
                Modifica il file <code className="bg-gray-200 px-1 rounded">frontend/.env</code>:
              </p>
              <pre className="bg-gray-800 text-green-400 p-3 rounded text-xs overflow-x-auto">
{`VITE_SUPABASE_URL=https://[tuo-project].supabase.co
VITE_SUPABASE_ANON_KEY=[tua-anon-key]`}
              </pre>
            </div>

            <div className="bg-blue-50 border-2 border-blue-200 rounded-lg p-4">
              <p className="text-sm text-blue-800">
                ℹ️ Dopo aver configurato, ricarica questa pagina
              </p>
            </div>
          </div>

          <div className="mt-6 text-center">
            <a 
              href="https://github.com/yourusername/loyalcard" 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-sm text-gray-500 hover:text-gray-700"
            >
              📖 Documentazione completa su GitHub
            </a>
          </div>
        </div>
      </div>
    )
  }

  return (
    <BrowserRouter>
      <AutoUpdateToast />
      <CookieBanner />
      <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          {/* Landing page */}
          <Route path="/" element={<LandingPage />} />
          {/* One real address per language, so each can be indexed on its own */}
          <Route path="/it" element={<LandingPage routeLang="it" />} />
          <Route path="/ro" element={<LandingPage routeLang="ro" />} />
          
          {/* Tenant selection */}
          <Route path="/select-tenant" element={<TenantSelector />} />
          
          {/* Client routes (public) */}
          <Route path="/dashboard" element={<UserDashboard />} />
          <Route path="/wallet" element={<ClientWallet />} />
          <Route path="/card" element={<ClientCard />} />
          <Route path="/card/:qrCode" element={<ClientCard />} />
          <Route path="/card/new" element={<ClientCard />} />
          <Route path="/recovery" element={<RecoveryPage />} />

          {/* Legal pages */}
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/cookie-policy" element={<CookiePolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/refund" element={PRICING_VISIBLE ? <RefundPolicy /> : <Navigate to="/terms" replace />} />
          <Route path="/acceptable-use" element={<AcceptableUsePolicy />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/business-terms" element={<BusinessTerms />} />
          <Route path="/register" element={<BusinessSignup />} />
          <Route path="/pricing" element={<Navigate to="/" replace />} />
          {SECTOR_ROUTES.map((r) => (
            <Route key={r.path} path={r.path} element={<SectorPage sector={r.id} routeLang={r.lang} />} />
          ))}

          {/* Admin routes (protected) */}
          <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route
            path="/admin/dashboard"
            element={requireOwner(<AdminDashboard />)}
          />
          <Route
            path="/admin/scan"
            element={session ? <ErrorBoundary><AdminScanner /></ErrorBoundary> : <Navigate to="/admin/login" />}
          />
          <Route
            path="/admin/reports"
            element={requireOwner(<AdminReports />)}
          />
          <Route
            path="/admin/rewards"
            element={requireOwner(<AdminRewards />)}
          />
          <Route
            path="/admin/products"
            element={requireOwner(<AdminProducts />)}
          />
          <Route
            path="/admin/settings"
            element={requireOwner(<AdminSettings />)}
          />

          {/* Super Admin routes (protected) */}
          <Route
            path="/super-admin/dashboard"
            element={session ? <SuperAdminDashboard /> : <Navigate to="/admin/login" />}
          />
        </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}

export default App
