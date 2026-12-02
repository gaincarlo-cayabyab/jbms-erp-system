'use client'

import { Users, Crown, Wallet, AlertCircle } from 'lucide-react'
import { Customer } from '@/types/customer'

export interface CustomerSummaryData {
  total: number
  dagupan: number
  manila: number
  repeat_vip: number
  total_points: number
  total_spent: number
  total_balance: number
}

interface CustomerSummaryCardsProps {
  customers: Customer[]
  summaryData?: CustomerSummaryData | null
  isLoading?: boolean
}

export default function CustomerSummaryCards({
  customers,
  summaryData,
  isLoading = false,
}: CustomerSummaryCardsProps) {
  const totalCustomers = summaryData ? summaryData.total : customers.length

  const repeatLoyalAccounts = summaryData
    ? summaryData.repeat_vip
    : customers.filter(
        (c) =>
          c.loyalty_tier === 'VIP Loyal' ||
          c.loyalty_tier === 'Repeat Buyer' ||
          (Number(c.total_orders) || 0) >= 2
      ).length

  const totalPoints = summaryData
    ? Number(summaryData.total_points || 0)
    : customers.reduce((sum, c) => sum + (Number(c.loyalty_points) || 0), 0)

  const totalOutstandingBalance = summaryData
    ? Number(summaryData.total_balance || 0)
    : customers.reduce((sum, c) => sum + (Number(c.balance) || 0), 0)

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
    }).format(amount)

  const totalSpendShown = summaryData
    ? Number(summaryData.total_spent || 0)
    : customers.reduce((sum, c) => sum + (Number(c.total_spent) || 0), 0)

  const cards = [
    {
      title: 'Total Customers',
      value: totalCustomers.toLocaleString(),
      subtitle: summaryData
        ? `Dagupan: ${summaryData.dagupan.toLocaleString()} · Manila: ${summaryData.manila.toLocaleString()} (7,015 combined)`
        : `${repeatLoyalAccounts.toLocaleString()} repeat & loyal buyers`,
      icon: Users,
      color: 'bg-blue-600',
    },
    {
      title: 'VIP & Repeat Buyers',
      value: repeatLoyalAccounts.toLocaleString(),
      subtitle:
        totalSpendShown > 0
          ? `Tracked Sales: ${formatCurrency(totalSpendShown)}`
          : 'Recognized at POS counter',
      icon: Crown,
      color: 'bg-amber-500',
    },
    {
      title: 'Customer Loyalty Points',
      value: totalPoints.toLocaleString('en-PH', { maximumFractionDigits: 0 }),
      subtitle: 'Accumulated rewards points across store branches',
      icon: Wallet,
      color: 'bg-emerald-600',
    },
    {
      title: 'Unpaid Order Balances',
      value: formatCurrency(totalOutstandingBalance),
      subtitle:
        totalOutstandingBalance > 0
          ? 'Pending balance on downpayments & pickups'
          : 'All customer balances settled',
      icon: AlertCircle,
      color: totalOutstandingBalance > 0 ? 'bg-rose-600' : 'bg-slate-600',
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon
        return (
          <div
            key={card.title}
            className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:shadow-md"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  {card.title}
                </p>
                {isLoading ? (
                  <div className="mt-2 h-8 w-24 animate-pulse rounded bg-zinc-200" />
                ) : (
                  <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">
                    {card.value}
                  </p>
                )}
              </div>
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ${card.color}`}>
                <Icon className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4 border-t border-zinc-100 pt-3">
              <p className="text-xs text-zinc-500 truncate">{card.subtitle}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
