'use client'

import { useState, useEffect, useTransition, useCallback } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import DashboardShell from '@/components/dashboard-shell'
import CustomerSummaryCards, { type CustomerSummaryData } from './customer-summary-cards'
import CustomerFormModal from './customer-form-modal'
import TablePagination from '@/components/ui/table-pagination'
import { getLoyaltyBadge } from '@/components/pos/pos-customer-selector'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import { createClient } from '@/lib/supabase/client'
import { useBranch } from '@/lib/branch-context'
import { Customer } from '@/types/customer'
import {
  Users,
  UserPlus,
  Search,
  Filter,
  RefreshCw,
  Phone,
  Mail,
  MapPin,
  AlertTriangle,
  SlidersHorizontal,
  X,
  Receipt,
  Crown,
  ShoppingBag,
  Sparkles,
  Building2,
} from 'lucide-react'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 10

export default function CustomersView() {
  const { activeBranchId } = useBranch()
  const searchParams = useSearchParams()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [summaryData, setSummaryData] = useState<CustomerSummaryData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  // Filters & 20-row Server Pagination
  const [branchFilter, setBranchFilter] = useState<string>(
    activeBranchId === 'manila_branch' ? 'manila_branch' : activeBranchId === 'all' ? 'all' : 'dagupan_main'
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'has_balance' | 'zero_balance'>('all')
  const [tierFilter, setTierFilter] = useState<'all' | 'VIP Loyal' | 'Repeat Buyer' | 'New Customer' | 'Corporate'>('all')
  const [sortBy, setSortBy] = useState<'highest_points' | 'highest_spend' | 'most_orders' | 'name_asc' | 'balance_desc' | 'newest'>('highest_points')
  const [currentPage, setCurrentPage] = useState(1)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    setBranchFilter(
      activeBranchId === 'manila_branch' ? 'manila_branch' : activeBranchId === 'all' ? 'all' : 'dagupan_main'
    )
    setCurrentPage(1)
  }, [activeBranchId])

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setCurrentPage(1)
    }, 220)
    return () => clearTimeout(t)
  }, [searchQuery])

  useEffect(() => {
    if (searchParams.get('new') === 'true') {
      setIsModalOpen(true)
    }
  }, [searchParams])

  // Server-side 20-row fetch + summary RPC (instant across 7,015+ customers)
  const loadCustomers = useCallback(async () => {
    setIsLoading(true)
    setFetchError(null)
    try {
      const supabase = createClient()
      const from = (currentPage - 1) * PAGE_SIZE
      const to = from + PAGE_SIZE - 1

      let query = supabase
        .from('customers')
        .select('*', { count: 'exact' })

      if (branchFilter !== 'all') {
        query = query.eq('branch_id', branchFilter)
      }

      if (debouncedSearch) {
        query = query.or(
          `name.ilike.%${debouncedSearch}%,contact_number.ilike.%${debouncedSearch}%,email.ilike.%${debouncedSearch}%`
        )
      }

      if (tierFilter !== 'all') {
        if (tierFilter === 'Corporate') {
          query = query.in('customer_type', ['Corporate', 'Reseller', 'Government'])
        } else {
          query = query.eq('loyalty_tier', tierFilter)
        }
      }

      if (balanceFilter === 'has_balance') {
        query = query.gt('balance', 0)
      } else if (balanceFilter === 'zero_balance') {
        query = query.lte('balance', 0)
      }

      if (sortBy === 'highest_points') {
        query = query.order('loyalty_points', { ascending: false }).order('name', { ascending: true })
      } else if (sortBy === 'highest_spend') {
        query = query.order('total_spent', { ascending: false }).order('name', { ascending: true })
      } else if (sortBy === 'most_orders') {
        query = query.order('total_orders', { ascending: false }).order('name', { ascending: true })
      } else if (sortBy === 'name_asc') {
        query = query.order('name', { ascending: true })
      } else if (sortBy === 'balance_desc') {
        query = query.order('balance', { ascending: false })
      } else {
        query = query.order('created_at', { ascending: false })
      }

      const [rowsRes, sumRes] = await Promise.all([
        query.range(from, to),
        supabase.rpc('get_customer_summary', { p_branch_id: branchFilter }),
      ])

      if (rowsRes.error) {
        throw new Error(rowsRes.error.message)
      }

      setCustomers((rowsRes.data as Customer[]) || [])
      setTotalCount(rowsRes.count ?? (rowsRes.data?.length || 0))

      if (!sumRes.error && sumRes.data) {
        setSummaryData(sumRes.data as CustomerSummaryData)
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to fetch customer data.'
      setFetchError(message)
    } finally {
      setIsLoading(false)
    }
  }, [currentPage, branchFilter, debouncedSearch, tierFilter, balanceFilter, sortBy])

  useEffect(() => {
    loadCustomers()
  }, [loadCustomers])

  const handleCustomerCreated = async (newCustomer: Customer) => {
    toast.success(`Customer "${newCustomer.name}" added!`)
    setCurrentPage(1)
    await loadCustomers()
  }

  const formatCurrency = (val: number | string) =>
    new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
    }).format(Number(val) || 0)

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return '—'
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
              Customers &amp; Rewards Directory
            </h1>
            <p className="mt-1 text-sm text-zinc-500">
              Look up customer contact info, loyalty points, store branch, and unpaid balances (10 per page).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                startTransition(() => {
                  loadCustomers()
                })
              }}
              disabled={isLoading || isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-2xs hover:bg-zinc-50 hover:text-zinc-900 transition disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <Link
              href="/pos"
              onClick={() => requestAppFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 shadow-2xs hover:bg-rose-100 transition active:scale-95"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>Open POS Counter</span>
            </Link>

            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-blue-700 transition active:scale-95"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add Customer</span>
            </button>
          </div>
        </div>

        {/* Summary Cards */}
        <CustomerSummaryCards
          customers={customers}
          summaryData={summaryData}
          isLoading={isLoading && !summaryData}
        />

        {fetchError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Unable to load customer records</p>
              <p className="mt-0.5 text-xs text-red-700">{fetchError}</p>
            </div>
          </div>
        )}

        {/* Main Content Area: Branch Tabs, Search, Filters, and 20-Row Table */}
        <div className="rounded-xl border border-zinc-200 bg-white shadow-sm overflow-hidden">
          <div className="border-b border-zinc-200 p-4 bg-zinc-50/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Branch Switcher Pills */}
              <div className="inline-flex rounded-xl bg-zinc-200/70 p-1">
                {[
                  { id: 'dagupan_main', label: `Dagupan Main${summaryData ? ` (${summaryData.dagupan.toLocaleString()})` : ''}` },
                  { id: 'manila_branch', label: `Manila Hub${summaryData ? ` (${summaryData.manila.toLocaleString()})` : ''}` },
                  { id: 'all', label: `All Customers${summaryData ? ` (${summaryData.total.toLocaleString()})` : ''}` },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setBranchFilter(b.id)
                      setCurrentPage(1)
                    }}
                    className={cn(
                      'rounded-lg px-3 py-1.5 text-xs font-bold transition',
                      branchFilter === b.id
                        ? 'bg-white text-indigo-700 shadow-2xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    )}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              {/* Search Input */}
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by customer name, phone #, or email..."
                  className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-9 text-sm text-zinc-900 placeholder-zinc-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Filters & Sorting */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Crown className="h-3.5 w-3.5 text-amber-500" />
                <select
                  value={tierFilter}
                  onChange={(e) => {
                    setTierFilter(e.target.value as typeof tierFilter)
                    setCurrentPage(1)
                  }}
                  className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-semibold text-zinc-700"
                >
                  <option value="all">All Customer Levels</option>
                  <option value="VIP Loyal">VIP Loyal</option>
                  <option value="Repeat Buyer">Repeat Buyer</option>
                  <option value="New Customer">New Customer</option>
                  <option value="Corporate">Corporate &amp; Resellers</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-zinc-400" />
                <select
                  value={balanceFilter}
                  onChange={(e) => {
                    setBalanceFilter(e.target.value as typeof balanceFilter)
                    setCurrentPage(1)
                  }}
                  className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700"
                >
                  <option value="all">All Balances</option>
                  <option value="has_balance">With Unpaid Balance</option>
                  <option value="zero_balance">Fully Paid (₱0)</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as typeof sortBy)
                    setCurrentPage(1)
                  }}
                  className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700"
                >
                  <option value="highest_points">Most Loyalty Points</option>
                  <option value="name_asc">Name (A-Z)</option>
                  <option value="newest">Newest Joined</option>
                  <option value="highest_spend">Highest Total Spend</option>
                  <option value="most_orders">Most Orders</option>
                  <option value="balance_desc">Highest Balance Due</option>
                </select>
              </div>

              {(searchQuery || tierFilter !== 'all' || balanceFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('')
                    setTierFilter('all')
                    setBalanceFilter('all')
                    setCurrentPage(1)
                  }}
                  className="text-xs text-blue-600 hover:text-blue-800 font-semibold px-2 py-1"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {/* 20-Row Max Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-zinc-600">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5">Customer</th>
                  <th scope="col" className="px-6 py-3.5">Phone &amp; Store</th>
                  <th scope="col" className="px-6 py-3.5">Level &amp; Points</th>
                  <th scope="col" className="px-6 py-3.5 text-right">Points / Spend</th>
                  <th scope="col" className="px-6 py-3.5 text-right">Unpaid Balance</th>
                  <th scope="col" className="px-6 py-3.5 text-right">Joined</th>
                  <th scope="col" className="px-6 py-3.5 text-center">POS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="px-6 py-4"><div className="h-4 w-40 rounded bg-zinc-200" /></td>
                      <td className="px-6 py-4"><div className="h-4 w-32 rounded bg-zinc-200" /></td>
                      <td className="px-6 py-4"><div className="h-5 w-24 rounded-full bg-zinc-200" /></td>
                      <td className="px-6 py-4"><div className="h-4 w-20 rounded bg-zinc-200 ml-auto" /></td>
                      <td className="px-6 py-4"><div className="h-4 w-16 rounded bg-zinc-200 ml-auto" /></td>
                      <td className="px-6 py-4"><div className="h-3 w-20 rounded bg-zinc-200 ml-auto" /></td>
                      <td className="px-6 py-4"><div className="h-6 w-14 rounded bg-zinc-200 mx-auto" /></td>
                    </tr>
                  ))
                ) : customers.length > 0 ? (
                  customers.map((customer) => {
                    const balance = Number(customer.balance) || 0
                    const points = Number(customer.loyalty_points) || 0
                    const totalSpent = Number(customer.total_spent) || 0
                    const badgeInfo = getLoyaltyBadge(customer.loyalty_tier, customer.customer_type)
                    const isManila = (customer.branch_id || '').includes('manila')

                    return (
                      <tr key={customer.id} className="hover:bg-zinc-50/70 transition-colors">
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-xs font-bold text-blue-700">
                              {customer.name?.charAt(0).toUpperCase() || 'C'}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-zinc-900 truncate max-w-xs">{customer.name}</p>
                              {customer.email ? (
                                <a
                                  href={`mailto:${customer.email}`}
                                  className="flex items-center gap-1 text-xs text-zinc-500 hover:text-blue-600 truncate mt-0.5"
                                >
                                  <Mail className="h-3 w-3 shrink-0" />
                                  <span className="truncate max-w-[200px]">{customer.email}</span>
                                </a>
                              ) : (
                                <span className="text-[11px] text-zinc-400">
                                  {customer.source || 'Walk In'} customer
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-6 py-3.5">
                          <div className="text-xs space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              {customer.contact_number ? (
                                <a
                                  href={`tel:${customer.contact_number}`}
                                  className="flex items-center gap-1 font-mono font-semibold text-zinc-800 hover:text-blue-600"
                                >
                                  <Phone className="h-3 w-3 text-zinc-400" />
                                  <span>{customer.contact_number}</span>
                                </a>
                              ) : (
                                <span className="text-zinc-400">No phone</span>
                              )}
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold border',
                                  isManila
                                    ? 'bg-sky-50 text-sky-700 border-sky-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                )}
                              >
                                <Building2 className="h-2.5 w-2.5" />
                                {isManila ? 'Manila' : 'Dagupan'}
                              </span>
                            </div>
                            {customer.address && (
                              <p className="flex items-center gap-1 text-zinc-500 truncate max-w-xs text-[11px]">
                                <MapPin className="h-3 w-3 text-zinc-400 shrink-0" />
                                <span className="truncate">{customer.address}</span>
                              </p>
                            )}
                          </div>
                        </td>

                        <td className="px-6 py-3.5">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold border',
                              badgeInfo.badgeClass
                            )}
                          >
                            <badgeInfo.icon className={cn('h-3.5 w-3.5', badgeInfo.iconColor)} />
                            <span>{badgeInfo.label}</span>
                          </span>
                        </td>

                        <td className="px-6 py-3.5 text-right">
                          {points > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-extrabold text-amber-800">
                              <Sparkles className="h-3 w-3" />
                              {points.toLocaleString('en-PH', { maximumFractionDigits: 0 })} pts
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-zinc-700">{formatCurrency(totalSpent)}</span>
                          )}
                        </td>

                        <td className="px-6 py-3.5 text-right">
                          <span className={cn('font-bold text-xs', balance > 0 ? 'text-rose-700' : 'text-emerald-700')}>
                            {formatCurrency(balance)}
                          </span>
                        </td>

                        <td className="px-6 py-3.5 text-right text-xs text-zinc-500">
                          {formatDate(customer.created_at)}
                        </td>

                        <td className="px-6 py-3.5 text-center">
                          <Link
                            href="/pos"
                            onClick={() => requestAppFullscreen()}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition"
                          >
                            <ShoppingBag className="h-3 w-3" />
                            <span>POS</span>
                          </Link>
                        </td>
                      </tr>
                    )
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-xs text-zinc-500">
                      <Users className="h-8 w-8 text-zinc-300 mx-auto mb-2" />
                      No customers matched your search or filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            currentPage={currentPage}
            totalItems={totalCount}
            pageSize={PAGE_SIZE}
            onPageChange={setCurrentPage}
            itemLabel="customers"
          />
        </div>
      </div>

      <CustomerFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={handleCustomerCreated}
      />
    </DashboardShell>
  )
}
