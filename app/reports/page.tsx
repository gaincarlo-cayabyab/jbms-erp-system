import { Suspense } from 'react'
import BusinessReportsView from '@/components/reports/business-reports-view'
import DashboardShell from '@/components/dashboard-shell'
import { SkeletonModuleView } from '@/components/ui/skeleton'

export const metadata = {
  title: 'Business Reports | JAPA Global',
  description: 'Daily, weekly, monthly, and yearly sales, cost, profit, and comparison reports in JAPA Global.',
}

function BusinessReportsFallback() {
  return (
    <DashboardShell>
      <SkeletonModuleView statCount={6} tableRows={8} tableCols={5} />
    </DashboardShell>
  )
}

export default function BusinessReportsPage() {
  return (
    <Suspense fallback={<BusinessReportsFallback />}>
      <BusinessReportsView />
    </Suspense>
  )
}
