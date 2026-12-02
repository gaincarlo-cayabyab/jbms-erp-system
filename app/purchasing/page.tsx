import { Suspense } from 'react'
import DashboardShell from '@/components/dashboard-shell'
import PurchasingView from '@/components/purchasing/purchasing-view'
import { SkeletonModuleView } from '@/components/ui/skeleton'

export const metadata = {
  title: 'Purchasing, Suppliers & Subcontractors | JAPA Global',
  description: 'Manage supplier Purchase Orders, stock-in weighted average costs, and Dagupan sewer piece-rate payouts.',
}

function PurchasingFallback() {
  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        <SkeletonModuleView statCount={4} tableRows={6} tableCols={7} />
      </div>
    </DashboardShell>
  )
}

export default function PurchasingPage() {
  return (
    <Suspense fallback={<PurchasingFallback />}>
      <DashboardShell>
        <div className="p-4 sm:p-6 lg:p-8 space-y-6">
          <PurchasingView />
        </div>
      </DashboardShell>
    </Suspense>
  )
}
