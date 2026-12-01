import { lazy, Suspense } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useBackgroundWork } from './hooks/useBackgroundWork'
import { BudgetsScreen } from './screens/BudgetsScreen'
import { TabBar } from './screens/components/TabBar'
import { HistoryScreen } from './screens/HistoryScreen'
import { HomeScreen } from './screens/HomeScreen'
import { PaymentsScreen } from './screens/PaymentsScreen'
import { ReviewScreen } from './screens/ReviewScreen'
import { SavingsScreen } from './screens/SavingsScreen'
import { SettingsScreen } from './screens/SettingsScreen'

// Charts are the heaviest part of the app; load them when Insights is opened (the service worker still precaches them).
const InsightsScreen = lazy(() => import('./screens/InsightsScreen').then((m) => ({ default: m.InsightsScreen })))

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeScreen />} />
      <Route path="/add" element={<Navigate to="/" replace />} />
      <Route path="/history" element={<HistoryScreen />} />
      <Route path="/insights" element={<Suspense fallback={null}><InsightsScreen /></Suspense>} />
      <Route path="/budgets" element={<BudgetsScreen />} />
      <Route path="/savings" element={<SavingsScreen />} />
      <Route path="/payments" element={<PaymentsScreen />} />
      <Route path="/settings" element={<SettingsScreen />} />
      <Route path="/review" element={<ReviewScreen />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export function App() {
  useBackgroundWork()
  return (
    <HashRouter>
      <div className="min-h-dvh bg-bg text-text">
        <main className="app-main mx-auto max-w-[480px]">
          <AppRoutes />
        </main>
        <TabBar />
      </div>
    </HashRouter>
  )
}

export default App
