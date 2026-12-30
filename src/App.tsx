import { lazy } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { db } from './db/db'
import { useBackgroundWork } from './hooks/useBackgroundWork'
import { useSettings } from './hooks/useSettings'
import { BudgetsScreen } from './screens/BudgetsScreen'
import { CategoriesScreen } from './screens/CategoriesScreen'
import { AddButton } from './screens/components/AddButton'
import { TabBar } from './screens/components/TabBar'
import { ScreenFiles } from './screens/components/ScreenFiles'
import { ScrollKeeper } from './screens/components/ScrollKeeper'
import { ToastHost } from './screens/components/Toast'
import { DebtPersonScreen } from './screens/DebtPersonScreen'
import { DebtsScreen } from './screens/DebtsScreen'
import { HistoryScreen } from './screens/HistoryScreen'
import { HomeScreen } from './screens/HomeScreen'
import { MoneyScreen } from './screens/MoneyScreen'
import { PastPaymentsScreen } from './screens/PastPaymentsScreen'
import { PaymentsScreen } from './screens/PaymentsScreen'
import { ReviewScreen } from './screens/ReviewScreen'
import { SavingsScreen } from './screens/SavingsScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { screenFrom } from './update'

// Charts are the heaviest part of the app; load them when Insights is opened (the service worker still precaches them).
const InsightsScreen = lazy(screenFrom(() => import('./screens/InsightsScreen').then((m) => ({ default: m.InsightsScreen }))))
// Opened a few times a year.
const TripsScreen = lazy(screenFrom(() => import('./screens/TripsScreen').then((m) => ({ default: m.TripsScreen }))))
const TripScreen = lazy(screenFrom(() => import('./screens/TripScreen').then((m) => ({ default: m.TripScreen }))))

// Rarely opened, so it needn't be read with Home.
const IncomeScreen = lazy(screenFrom(() => import('./screens/IncomeScreen').then((m) => ({ default: m.IncomeScreen }))))

// Opening the database takes a moment, and that passes while the first screen is being drawn.
db.open().catch(() => {}) // the first read says what is wrong

export function AppRoutes() {
  return (
    <>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        {/* The home-screen icon's "Add spending" shortcut: Home with the entry box ready to type in. */}
        <Route path="/add" element={<HomeScreen />} />
        <Route path="/money" element={<MoneyScreen />} />
        <Route path="/history" element={<HistoryScreen />} />
        <Route path="/insights" element={<ScreenFiles><InsightsScreen /></ScreenFiles>} />
        <Route path="/budgets" element={<BudgetsScreen />} />
        <Route path="/savings" element={<SavingsScreen />} />
        <Route path="/debts" element={<DebtsScreen />} />
        <Route path="/debts/:key" element={<DebtPersonScreen />} />
        <Route path="/income" element={<ScreenFiles><IncomeScreen /></ScreenFiles>} />
        <Route path="/payments" element={<PaymentsScreen />} />
        <Route path="/payments/:id" element={<PastPaymentsScreen />} />
        <Route path="/trips" element={<ScreenFiles><TripsScreen /></ScreenFiles>} />
        <Route path="/trips/:id" element={<ScreenFiles><TripScreen /></ScreenFiles>} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/categories" element={<CategoriesScreen />} />
        <Route path="/review" element={<ReviewScreen />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ScrollKeeper />
      <AddButton />
      <ToastHost />
    </>
  )
}

export function App() {
  useBackgroundWork()
  const { hideAmounts } = useSettings()
  return (
    <HashRouter>
      <div className={`min-h-dvh bg-bg text-text ${hideAmounts ? 'hide-amounts' : ''}`}>
        <main className="app-main mx-auto max-w-[480px]">
          <AppRoutes />
        </main>
        <TabBar />
      </div>
    </HashRouter>
  )
}

export default App
