import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AddScreen } from './screens/AddScreen'
import { BudgetsScreen } from './screens/BudgetsScreen'
import { TabBar } from './screens/components/TabBar'
import { HistoryScreen } from './screens/HistoryScreen'
import { InsightsScreen } from './screens/InsightsScreen'
import { ReviewScreen } from './screens/ReviewScreen'
import { SettingsScreen } from './screens/SettingsScreen'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/add" replace />} />
      <Route path="/add" element={<AddScreen />} />
      <Route path="/history" element={<HistoryScreen />} />
      <Route path="/insights" element={<InsightsScreen />} />
      <Route path="/budgets" element={<BudgetsScreen />} />
      <Route path="/settings" element={<SettingsScreen />} />
      <Route path="/review" element={<ReviewScreen />} />
      <Route path="*" element={<Navigate to="/add" replace />} />
    </Routes>
  )
}

export function App() {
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
