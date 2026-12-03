'use client'

import { TrendingUp, TrendingDown, Receipt, AlertCircle } from 'lucide-react'
import { PesoIcon } from '@/components/ui/peso-icon'

interface FinancialsSummaryCardsProps {
  grossRevenue: number
  totalExpenses: number
  expenseCount?: number
  ownerDraws?: number
  accountsReceivable: number
  paidOrdersCount: number
  unpaidOrdersCount: number
  periodLabel?: string
  isLoading?: boolean
}

export default function FinancialsSummaryCards({
  grossRevenue,
  totalExpenses,
  expenseCount = 0,
  ownerDraws = 0,
  accountsReceivable,
  paidOrdersCount,
  unpaidOrdersCount,
  periodLabel,
  isLoading = false,
}: FinancialsSummaryCardsProps) {
  const netProfit = grossRevenue - totalExpenses
  const isProfitable = netProfit >= 0

  const profitMargin =
    grossRevenue > 0 ? Math.round((netProfit / grossRevenue) * 100) : 0

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
    }).format(val)
  }

  const cards = [
    {
      title: `Store Revenue${periodLabel ? ` (${periodLabel})` : ''}`,
      value: formatCurrency(grossRevenue),
      subtitle: `${paidOrdersCount} collected sales & POS receipts`,
      icon: TrendingUp,
      color: 'bg-emerald-600',
      borderTint: 'border-emerald-200/80 bg-gradient-to-br from-emerald-50/50 via-white to-white',
    },
    {
      title: 'Operating Expenses',
      value: formatCurrency(totalExpenses),
      subtitle:
        expenseCount > 0
          ? `${expenseCount} payouts (Payroll, Sewers, Courier, Supplies)${ownerDraws > 0 ? ` · Excl. ${formatCurrency(ownerDraws)} Draws` : ''}`
          : 'Payroll, sewers, couriers, supplies & vouchers',
      icon: Receipt,
      color: 'bg-rose-600',
      borderTint: 'border-rose-200/80 bg-gradient-to-br from-rose-50/50 via-white to-white',
    },
    {
      title: 'Net Operating Profit',
      value: formatCurrency(netProfit),
      subtitle: isProfitable
        ? `${profitMargin}% clean store operating margin`
        : 'Operating expenses exceeded inflows',
      icon: isProfitable ? PesoIcon : TrendingDown,
      color: isProfitable ? 'bg-indigo-600' : 'bg-red-600',
      borderTint: 'border-indigo-200/80 bg-gradient-to-br from-indigo-50/50 via-white to-white',
      highlightProfit: true,
    },
    {
      title: 'Open Accounts Receivable',
      value: formatCurrency(accountsReceivable),
      subtitle: `${unpaidOrdersCount} pending / partial invoices to collect`,
      icon: AlertCircle,
      color: accountsReceivable > 0 ? 'bg-amber-600' : 'bg-slate-600',
      borderTint: 'border-amber-200/80 bg-gradient-to-br from-amber-50/50 via-white to-white',
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon
        return (
          <div
            key={card.title}
            className={`flex flex-col justify-between rounded-2xl border p-5 shadow-2xs transition hover:shadow-md ${card.borderTint}`}
          >
            <div className="flex items-start justify-between">
              <div className="min-w-0 flex-1 pr-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  {card.title}
                </p>
                {isLoading ? (
                  <p className="mt-2.5 text-base font-bold text-slate-400 animate-pulse">
                    Loading…
                  </p>
                ) : (
                  <p
                    className={`mt-2 text-2xl font-black tracking-tight sm:text-[26px] truncate tabular-nums ${
                      card.highlightProfit
                        ? isProfitable
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {card.value}
                  </p>
                )}
              </div>
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${card.color}`}
              >
                <Icon className="h-5 w-5" />
              </div>
            </div>

            <div className="mt-3 border-t border-slate-100 pt-2.5">
              {isLoading ? (
                <p className="text-[11px] font-medium text-slate-400">Loading records…</p>
              ) : (
                <p className="text-[11px] font-medium text-slate-500 truncate" title={card.subtitle}>
                  {card.subtitle}
                </p>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
