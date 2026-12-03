'use client'

import { useState, useMemo, useEffect } from 'react'
import Link from 'next/link'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import {
  Search,
  Package,
  ShoppingCart,
  Wallet,
  Layers,
  ArrowLeftRight,
  Users,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Info,
  BookOpen,
  Lightbulb,
  Sparkles,
  RefreshCw,
  Receipt,
  Eye,
  SlidersHorizontal,
  X,
  ShoppingBag,
  FileBarChart2,
  Compass,
  History,
  ArrowRight,
  ListChecks,
} from 'lucide-react'
import { PesoIcon } from '@/components/ui/peso-icon'
import { DISPATCH_VEHICLES, VehicleSvgIcon } from '@/components/ui/shipping-vehicle-picker'
import { useAuth } from '@/lib/auth-context'
import { cn } from '@/lib/utils'

interface HelpItem {
  question: string
  whatItDoes: string
  steps?: string[]
  answer?: string
  example?: string
  tip?: string
  goToHref?: string
  goToLabel?: string
}

interface HelpSection {
  id: string
  title: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  color: 'rose' | 'amber' | 'emerald' | 'teal' | 'indigo' | 'violet' | 'blue' | 'cyan'
  items: HelpItem[]
}

const ROLE_ALLOWED_SECTIONS: Record<string, string[]> = {
  Admin: [
    'getting_started',
    'pos',
    'sales',
    'customers',
    'production',
    'inventory',
    'purchasing',
    'transfers',
    'cash',
    'financials',
    'reports',
    'audit',
  ],
  Manager: [
    'getting_started',
    'pos',
    'sales',
    'customers',
    'production',
    'inventory',
    'purchasing',
    'transfers',
    'cash',
    'reports',
  ],
  Cashier: ['getting_started', 'pos', 'customers'],
  Inventory: ['getting_started', 'inventory', 'transfers', 'purchasing', 'production'],
  Staff: ['getting_started', 'production', 'inventory'],
}

function normalizeRole(rawRole: string | undefined | null): string {
  if (!rawRole) return 'Admin'
  if (rawRole === 'Store_Manager' || rawRole === 'Manager') return 'Manager'
  if (rawRole === 'Cashier') return 'Cashier'
  if (rawRole === 'Inventory') return 'Inventory'
  if (rawRole === 'Production_Staff' || rawRole === 'Staff') return 'Staff'
  if (rawRole === 'Admin' || rawRole === 'Accountant') return 'Admin'
  return 'Manager'
}

const helpSections: HelpSection[] = [
  {
    id: 'getting_started',
    title: 'Quick Start & Navigation',
    description: 'How the 3-group sidebar, store switcher, and 10-row max pagination work across JAPA Global.',
    icon: Compass,
    color: 'indigo',
    items: [
      {
        question: 'How is the menu organized? (Front Desk · Print Shop & Stock · Money & Reports)',
        whatItDoes: 'Groups everyday store screens into 3 clean sections in the left sidebar so staff never hunt through technical ERP modules.',
        steps: [
          'Front Desk: Use Home Overview for daily status, POS Counter for walk-in checkout, Orders & Quotes for custom print jobs, and Customers to search our 7,015+ customer list.',
          'Print Shop & Stock: Use Print Jobs for the production board, Products & Stock to check shirt/ink inventory, and Suppliers & Transfers to restock or pay Dagupan sewers.',
          'Money & Reports: Use Cash & Bank for drawers, BDO deposits, and Z-Reads; Income & Expenses for itemized bills; and Business Reports for Daily/Weekly/Monthly/Yearly reports & AI Store Health.',
          'Footer Utilities: Activity History (audit trail) and Help Guide sit quietly at the bottom of the sidebar.',
        ],
        tip: 'On mobile or smaller tablets, tap the menu button at the top-left to open or close the sidebar anytime.',
        goToHref: '/',
        goToLabel: 'Go to Home Overview',
      },
      {
        question: 'How do tables and pagination work? (10 lines max per page)',
        whatItDoes: 'Every data table across the system limits rows to 10 lines per page so pages load fast and you never scroll endlessly.',
        steps: [
          'Look at the bottom of any table (Customers, Orders, Products, Cash Journal, Reports, etc.) for the "Showing 1–10 of X" bar.',
          'Click Prev, Next, or a specific page number to jump cleanly between pages.',
          'Use the search box or status filter above the table first — filters narrow all matching rows immediately and reset back to Page 1.',
        ],
        example: 'Even with 7,015 customers or 2,556 products, typing "Alvin" filters the database in milliseconds and shows 10 clean matches.',
      },
      {
        question: 'How do I switch between Dagupan Main and Manila Hub?',
        whatItDoes: 'Filters stock counts, alerts, and reports to a specific branch or combines all branches.',
        steps: [
          'Click the Branch Switcher dropdown in the top header bar (or inside Customers / Business Reports).',
          'Pick "JAPA Dagupan (Main Branch)" for Dagupan counter focus, "JAPA Manila Hub" for Manila, or "All Branches Combined" for company-wide totals.',
        ],
        tip: 'Most reports default to Dagupan Main first so Dagupan managers see local numbers right away.',
      },
    ],
  },
  {
    id: 'pos',
    title: 'POS Counter',
    description: 'Ring up walk-in or pickup orders, scan barcodes, split payments, apply discounts, and record drawer paid-outs.',
    icon: Receipt,
    color: 'rose',
    items: [
      {
        question: 'How to ring up a walk-in or pickup customer order from start to receipt',
        whatItDoes: 'Creates a paid order (or unpaid quotation), updates shelf stock, and adds money straight into your register drawer, GCash, or BDO account.',
        steps: [
          'Open POS Counter from the left sidebar (automatically enters full-screen touch mode).',
          'Scan the product barcode or type the shirt/material name in the search bar, then tap a tile to add it to the cart.',
          'Optional: Tap the customer selector box to attach an existing profile from the 7,015 customer directory (or quick-add a new customer).',
          'Tap + / - to adjust quantities, apply Senior/PWD (20%) or promo discounts if needed, and pick Cash, GCash, or BDO Bank Transfer.',
          'Enter the cash tendered using the 56px touch keypad and click Complete Sale to print/log the receipt.',
        ],
        example: 'Customer buys 2 Shorts (₱200) in Cash: drawer rises by ₱200 and a completed POS Sales row appears in Cash & Bank.',
        tip: 'If the customer only wants a price estimate, click "Save as Quotation" instead — quotations NEVER deduct shirt inventory until converted to an order.',
        goToHref: '/pos',
        goToLabel: 'Open POS Counter',
      },
      {
        question: 'How to set Order Delivery Mode & pick one of the 6 Delivery Vehicles',
        whatItDoes: 'Tracks how the order will leave the shop and automatically adds Shipping Fees onto the receipt total.',
        steps: [
          'In the POS cart panel, switch Order Type from "Walk-in" to "Delivery" (or "Pickup").',
          'When "Delivery" is chosen, select one of the 6 Dispatch Vehicles: Motorcycle, Car, Van, Light Truck, Provincial Bus (Partas/Victory Liner), or Express Courier (J&T/LBC).',
          'Enter the customer phone number, delivery address, courier tracking/waybill # (if ready), and Shipping Fee amount.',
          'Confirm checkout — Shipping Fee is totaled cleanly on the invoice.',
        ],
      },
      {
        question: 'How to record a Paid Out or Money In from the Cash Drawer without leaving POS',
        whatItDoes: 'Logs cashier payouts (sewer wages, Lalamove riders, snacks, materials, BDO deposits, owner draws) directly from the counter till.',
        steps: [
          'Click the pink "Paid Out / In" button in the top bar of POS Counter.',
          'Choose "Paid Out" (money leaving drawer) or "Money In" (cash added/change fund).',
          'Tap one of the 1-tap presets (Courier SF, Subcontractor / Sewer Fees, Staff Cash Advance, Materials, Utilities, BDO Bank Deposit, or Owner / Mam Bel Draw).',
          'Type the peso amount, payee name, and quick note, then click Save.',
        ],
        tip: 'BDO Bank Deposits and Owner Draws are automatically separated from Store Operating Expenses so your monthly profit margin stays accurate.',
      },
      {
        question: 'How to do a Safe Drop during a busy shift',
        whatItDoes: 'Moves excess cash bills out of the front counter drawer into the Manager Safe to stay below register cash limits.',
        steps: [
          'Count excess bills in the front cash drawer when total cash climbs above your float threshold.',
          'Click "Safe Drop" inside Cash & Bank (or have a Manager confirm the Safe Drop amount).',
          'Select Source = POS Cash Drawer and Destination = Manager Safe, then enter the amount and Manager PIN if prompted.',
        ],
      },
    ],
  },
  {
    id: 'sales',
    title: 'Orders & Quotes',
    description: 'Create custom printing quotes with profit preview, convert quotes to orders, send Print Jobs, and collect balances.',
    icon: ShoppingCart,
    color: 'cyan',
    items: [
      {
        question: 'How the 4-Step MultiPrint Workflow works (Quote → Order → Print Job → Collect Balance)',
        whatItDoes: 'Eliminates re-typing customer info or item lines across quotations, orders, production tickets, and payment collection.',
        steps: [
          'Step 1 — Create Quote: Click "+ New Order / Quote" and save as a Quotation. Enter Estimated Material & Sewer Cost to preview Est. Profit (₱) and Gross Margin (%) right inside the form.',
          'Step 2 — Confirm Order: Once the client approves, open the quote and click "Convert to Order" to confirm and reserve stock.',
          'Step 3 — Send to Print Jobs: Click "Send to Job Order" to create a shop floor ticket with customer name, items, deadline, and dispatch vehicle already pre-filled.',
          'Step 4 — Collect Remaining Balance: When Print Jobs marks the job "Ready" or "Done", the order updates automatically. Click "Collect Balance" to receive remaining Cash, GCash, or BDO payment.',
        ],
        example: 'Client puts ₱5,000 downpayment (GCash) on a ₱12,000 jersey order. Balance Due shows ₱7,000. On pickup day, click "Collect Balance" -> ₱7,000 logs into Cash & Bank and marks the order Fully Paid.',
        goToHref: '/sales',
        goToLabel: 'Open Orders & Quotes',
      },
    ],
  },
  {
    id: 'customers',
    title: 'Customers & Rewards',
    description: 'Search 7,015+ Dagupan & Manila profiles, track loyalty points, credit limits, and unpaid balances.',
    icon: Users,
    color: 'blue',
    items: [
      {
        question: 'How to find any of our 7,015 imported customers quickly',
        whatItDoes: 'Searches all Dagupan Main (3,397) and Manila Hub (3,618) customer records 10 rows at a time without slowing down your browser.',
        steps: [
          'Open "Customers" under Front Desk in the sidebar.',
          'Click All Customers (7,015), Dagupan Main (3,397), or Manila Hub (3,618) pill tabs — or toggle "With Past Orders" to see repeat buyers first.',
          'Type part of the customer name, phone number, or email in the search bar (e.g. "Zoren" or "0945").',
          'Click any customer row (or the green "Report" button) to open their 360° AI Customer Report: see ordering frequency (e.g. Every 2.4 days), Spend & Order Timeline charts, Favorite Print Products, Payment Channels, and full Past Orders history (10 per page)!',
        ],
        tip: 'Need to add a walk-in client on the spot? Click "+ Add Customer" at the top right, or add them straight inside POS Counter during checkout.',
        goToHref: '/customers',
        goToLabel: 'Open Customers Directory',
      },
    ],
  },
  {
    id: 'production',
    title: 'Print Jobs & Shop Floor',
    description: 'Track sublimation, silkscreen, embroidery, and signage tickets across 7 print-shop stages.',
    icon: Layers,
    color: 'violet',
    items: [
      {
        question: 'How to create a ticket with the 3-Step Print Job Wizard & manage the 7 stages',
        whatItDoes: 'Gives artists, printers, sewers, and front-desk cashiers a clean colorful board showing where every custom print job stands.',
        steps: [
          'Open "Print Jobs" under Print Shop & Stock in the sidebar.',
          'Click "+ New Print Job" (or click "Ticket →" on any Customer Print Order card waiting at the top) to launch the 3-Step Guided Wizard: Step 1 Pick Print Type, Branch & Order -> Step 2 Print Specs, Operator & Artwork -> Step 3 Due Date, Job Cost & Delivery Vehicle.',
          'Track or advance jobs across all 7 color-coded columns: 1. Queued -> 2. Artwork / Film -> 3. Printing -> 4. Sewing / Cut -> 5. QC Check -> 6. Ready Pickup -> 7. Claimed.',
          'Click "Floor Graph" at the top anytime to view bottlenecks across stages, or "Ticket" on any card to print a shop routing slip.',
        ],
        tip: 'Moving a Print Job to "Ready Pickup" or "Claimed" automatically updates the linked order status inside Orders & Quotes.',
        goToHref: '/production',
        goToLabel: 'Open Print Jobs Board',
      },
    ],
  },
  {
    id: 'inventory',
    title: 'Products & Stock',
    description: 'Manage 2,556 print-shop SKUs, shelf counts (S_avail / S_res), barcodes, and low-stock alerts.',
    icon: Package,
    color: 'emerald',
    items: [
      {
        question: 'How to read S_avail, S_res, S_audit and adjust physical shelf stock',
        whatItDoes: 'Keeps walk-in sales and printing jobs from selling the same batch of blank shirts twice.',
        steps: [
          'Open "Products & Stock" and switch category tabs (Apparel Brands, Digital Consumables, Silkscreen Supplies, Sublimation, Media Supplies).',
          'Check S_avail (units ready on the shelf to sell now) vs S_res (units reserved for a confirmed print job).',
          'To fix a count after a manual shelf check, click "Adjust" on the product row, pick Add / Subtract / Set, select the reason (e.g., Physical Inventory Audit), and save.',
        ],
        example: 'If you count 100 Black Drifit shirts on the rack and 30 are reserved for a printing job, S_avail shows 70 and S_res shows 30.',
        tip: 'Any item dropping at or below its Reorder Level automatically lights up as Low Stock in Home Overview and Business Reports.',
        goToHref: '/inventory',
        goToLabel: 'Open Products & Stock',
      },
    ],
  },
  {
    id: 'purchasing',
    title: 'Suppliers & Dagupan Sewers',
    description: 'Order shirts and supplies, auto-update average item cost, and pay Dagupan sewers piece-rate wages.',
    icon: ShoppingBag,
    color: 'cyan',
    items: [
      {
        question: 'How to restock products from suppliers and update average cost price automatically',
        whatItDoes: 'Adds incoming supplier deliveries directly into branch stock and recalculates weighted-average item cost cleanly.',
        steps: [
          'Open "Suppliers & Transfers" under Print Shop & Stock.',
          'Click "+ New Purchase Order", pick your Supplier and Branch (Dagupan Main or Manila Hub), and add the items with Qty & Unit Cost.',
          'When boxes arrive at the store, open the PO and click "Receive & Pay".',
          'Choose Cash, GCash, or BDO if paying now (logs straight into Cash & Bank) or leave on Supplier Credit (adds to Open AP Bills).',
        ],
        goToHref: '/purchasing',
        goToLabel: 'Open Suppliers & Transfers',
      },
      {
        question: 'How to record payouts to Dagupan Sewers (Somera, Daisy, Ate Liza, Lyn Vidal, Claire)',
        whatItDoes: 'Tracks sewing batches, piece rates, and paid-out disbursements in one ledger.',
        steps: [
          'Click "+ Sewer Job Payout" inside Suppliers & Transfers (or use POS Paid Out -> Subcontractor / Sewer Payout).',
          'Select the sewer (e.g. Ate Liza or Somera), enter garment batch description, quantity sewn, and amount.',
          'Click "Receive & Pay" when garments finish to record the payout cleanly under store operating costs.',
        ],
      },
    ],
  },
  {
    id: 'transfers',
    title: 'Branch Stock Transfers',
    description: 'Move apparel, inks, or tarpaulins safely between Dagupan Main and Manila Hub.',
    icon: ArrowLeftRight,
    color: 'blue',
    items: [
      {
        question: 'How to send stock from Manila Hub to Dagupan Main (or vice versa)',
        whatItDoes: 'Prevents items on a delivery truck or Victory Liner bus from being accidentally sold while in transit.',
        steps: [
          'Open "Suppliers & Transfers" and click the Branch Stock Transfers tab (or click "Branch Transfers" in Products & Stock).',
          'Click "+ New Transfer Request", choose Sending Branch and Receiving Branch.',
          'Select the Delivery Vehicle (Motorcycle, Car, Van, Truck, Provincial Bus, Express Courier), courier line & waybill #, then add the items and click Dispatch.',
          'Once boxes physically arrive at the destination branch, staff there click "Receive & Verify" to add quantities to their shelf count.',
        ],
        goToHref: '/transfers',
        goToLabel: 'Open Branch Transfers',
      },
    ],
  },
  {
    id: 'cash',
    title: 'Cash & Bank',
    description: 'Manage drawers, safes & BDO/GCash accounts, finish daily Z-Read counts, and import POS CSV files.',
    icon: Wallet,
    color: 'amber',
    items: [
      {
        question: 'How to understand the 4 Accounting Buckets (so Store Profit stays accurate)',
        whatItDoes: 'Separates real business costs from moving your own cash to BDO or owner personal draws.',
        steps: [
          'Bucket 1 — Operating Inflow (+): POS Retail Sales (Cash, GCash, BDO, Check) & Customer Balance Collections.',
          'Bucket 2 — Operating Outflow (-): True store expenses (Sewers, Suppliers, Courier Shipping, Bills, Supplies, Staff Cash Advances).',
          'Bucket 3 — Treasury Transfer: Moving cash between your own accounts (Cash Drawer -> BDO Deposit or Safe Drop). Does NOT reduce net profit!',
          'Bucket 4 — Owner Draw: Owner / Mam Bel Draw. Tracked cleanly in your Cashflow Waterfall without making the store look unprofitable.',
        ],
        example: 'If Dagupan collects ₱879k in inflows, spends ₱551k on true store costs, deposits ₱189k into BDO, and logs ₱154k owner draws, True Operating Profit is +₱328k — not a fake loss!',
        goToHref: '/cash-management',
        goToLabel: 'Open Cash & Bank',
      },
      {
        question: 'How to perform a Daily Shift Closing Count (Z-Read) with bill & coin tally',
        whatItDoes: 'Compares physical bills and coins inside the cashier drawer against expected ERP cash totals at closing time.',
        steps: [
          'Open Cash & Bank and click "+ Close Shift / Z-Read".',
          'Select POS Cash Drawer 01 — Dagupan (or Manila), count physical ₱1,000, ₱500, ₱200, ₱100, ₱50, ₱20 bills and coins.',
          'The counter calculates Actual Physical Cash automatically and highlights any Over or Short difference vs Expected.',
          'Enter closing remarks and submit to lock the daily Z-Read.',
        ],
      },
      {
        question: 'How to import a MultiPrint / POS Cashflow CSV file',
        whatItDoes: 'Loads historical daily drawer Paid In/Out logs and POS sales receipts safely with automatic duplicate checks.',
        steps: [
          'Click the green "Import CSV" button inside Cash & Bank.',
          'Upload your 2-section POS CSV export and inspect the preview (total inflows, outflows, receipt count).',
          'Confirm import to insert non-duplicate entries directly into Supabase.',
        ],
      },
    ],
  },
  {
    id: 'financials',
    title: 'Income & Expenses',
    description: 'Inspect itemized sales income orders, log store bills, and review monthly charts (Admin).',
    icon: PesoIcon,
    color: 'teal',
    items: [
      {
        question: 'How to log a new Store Expense (Rent, Electric Bill, Supplies, Repairs)',
        whatItDoes: 'Records manual store bills outside the POS register and includes them in monthly profit and reports.',
        steps: [
          'Open "Income & Expenses" under Money & Reports.',
          'Click "+ Record Expense" at the top right.',
          'Pick Branch, Expense Category (Rent, Utilities, Supplies, etc.), Amount, Payment Method, Date, and Reference #, then save.',
          'Switch between Sales Income (10/page), Shop Expenses (10/page), and Profit Summary & Charts tabs anytime.',
        ],
        goToHref: '/financials',
        goToLabel: 'Open Income & Expenses',
      },
    ],
  },
  {
    id: 'reports',
    title: 'Business Reports & AI Health',
    description: 'Daily/Weekly/Monthly/Yearly reports, Period vs Period & Branch comparisons, AI Store Health Doctor & 12 graphs.',
    icon: FileBarChart2,
    color: 'blue',
    items: [
      {
        question: 'How to use Daily, Weekly, Monthly, and Yearly Reports + Compare Mode',
        whatItDoes: 'Lets you compare today vs yesterday, this week vs last week, November vs October, or Dagupan Main vs Manila Hub side by side.',
        steps: [
          'Open "Business Reports" under Money & Reports in the sidebar.',
          'Choose Report Type: Daily (hour-by-hour), Weekly (Mon–Sun), Monthly (day-by-day + Week 1–5), or Yearly (Jan–Dec).',
          'Select your Store Branch and Period A date/month/year (or tap "Latest Data" at top right to jump straight to your latest active records).',
          'Keep "Compare: ON" and choose: vs Previous Period, vs 4 Weeks Ago, vs Last Year, vs Other Branch (Dagupan vs Manila), or vs Custom Period B.',
        ],
        goToHref: '/reports',
        goToLabel: 'Open Business Reports',
      },
      {
        question: 'How to read the AI Business Teller, 12 Visual Graphs & Printable Scorecards',
        whatItDoes: 'Diagnoses business health across 6 pillars (0–100 Score, Grade A+ to D), explains your numbers in plain English, and exports Excel/PDF.',
        steps: [
          'Check the top AI Health Banner: see your 0–100 Health Score, Grade, 6-Pillar Radar Chart, "For every ₱100 earned" split, Warnings, and Smart Next Moves.',
          'Scroll through the 12 Graphs (Waterfall Bridge, Cumulative Sales Pace, Rush-Hour Heatmap, Payment Channels, Product Mix, Top 8 Items, Expense Comparison, Unpaid AR Aging, Shift Drawer Variance).',
          'Switch tabs for the Side-by-Side Scorecard, Time Slots & Daily Z-Reads, Top Customers/Sewers/AR, and Inventory Shelf Value.',
          'Click "Download CSV" for Excel or "Print / PDF" for a clean report printout.',
        ],
        tip: 'The Busy Days & Rush Hours Heatmap shows which days and counter hours bring in the most money so you can schedule staff smarter.',
      },
    ],
  },
  {
    id: 'audit',
    title: 'Activity History',
    description: 'Full security log of branch transfers, stock adjustments, cash changes, and staff logins (Admin).',
    icon: History,
    color: 'indigo',
    items: [
      {
        question: 'How to audit stock changes, price edits, or branch transfers',
        whatItDoes: 'Keeps an uneditable chronological trail showing who did what, when, and in which branch (10 rows per page).',
        steps: [
          'Open "Activity History" from the bottom utility area in the sidebar.',
          'Filter by Transfers, Stock, Price, or Security Events, or search by staff member / reference #.',
          'Click any row to inspect the before/after values, or click Export CSV for your records.',
        ],
        goToHref: '/audit',
        goToLabel: 'Open Activity History',
      },
    ],
  },
]

function HelpSectionCard({
  section,
  searchQuery,
  isDetailedView,
}: {
  section: HelpSection
  searchQuery: string
  isDetailedView: boolean
}) {
  const [isOpen, setIsOpen] = useState(section.id === 'getting_started' || section.id === 'reports')
  const [openItem, setOpenItem] = useState<number | null>(0)
  const Icon = section.icon

  const colorMap: Record<string, string> = {
    rose: 'bg-rose-50 border-rose-200 text-rose-700',
    amber: 'bg-amber-50 border-amber-200 text-amber-700',
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    teal: 'bg-teal-50 border-teal-200 text-teal-700',
    indigo: 'bg-indigo-50 border-indigo-200 text-indigo-700',
    violet: 'bg-violet-50 border-violet-200 text-violet-700',
    blue: 'bg-blue-50 border-blue-200 text-blue-700',
    cyan: 'bg-cyan-50 border-cyan-200 text-cyan-700',
  }

  const iconColorMap: Record<string, string> = {
    rose: 'text-rose-600',
    amber: 'text-amber-600',
    emerald: 'text-emerald-600',
    teal: 'text-teal-600',
    indigo: 'text-indigo-600',
    violet: 'text-violet-600',
    blue: 'text-blue-600',
    cyan: 'text-cyan-600',
  }

  const filteredItems = searchQuery.trim()
    ? section.items.filter((item) => {
        const hay = `${item.question} ${item.whatItDoes} ${item.answer || ''} ${(item.steps || []).join(' ')} ${item.example || ''} ${item.tip || ''}`.toLowerCase()
        return hay.includes(searchQuery.toLowerCase())
      })
    : section.items

  if (searchQuery.trim() && filteredItems.length === 0) return null

  const isSectionExpanded = isDetailedView || (searchQuery.trim() ? true : isOpen)

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white shadow-xs overflow-hidden transition hover:border-zinc-300">
      <button
        type="button"
        onClick={() => !isDetailedView && !searchQuery.trim() && setIsOpen(!isOpen)}
        className="w-full flex items-center gap-4 p-5 text-left hover:bg-zinc-50/70 transition"
      >
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${colorMap[section.color]} shadow-2xs`}>
          <Icon className={`h-5 w-5 ${iconColorMap[section.color]}`} />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-bold text-zinc-900">{section.title}</h3>
          <p className="text-xs text-zinc-500 truncate">{section.description}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-semibold text-zinc-500 bg-zinc-100 px-2.5 py-0.5 rounded-md">
            {filteredItems.length} {filteredItems.length === 1 ? 'guide' : 'guides'}
          </span>
          {!isDetailedView && !searchQuery.trim() && (
            isSectionExpanded ? (
              <ChevronUp className="h-4 w-4 text-zinc-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-zinc-400" />
            )
          )}
        </div>
      </button>

      {isSectionExpanded && (
        <div className="border-t border-zinc-100 divide-y divide-zinc-100 bg-zinc-50/30">
          {filteredItems.map((item, idx) => {
            const isItemOpen = isDetailedView || Boolean(searchQuery.trim()) || openItem === idx
            return (
              <div key={idx} className="px-5 transition hover:bg-white">
                <button
                  type="button"
                  onClick={() => !isDetailedView && !searchQuery.trim() && setOpenItem(openItem === idx ? null : idx)}
                  className="w-full flex items-center justify-between gap-3 py-3.5 text-left"
                >
                  <span className="text-sm font-bold text-zinc-900">{item.question}</span>
                  {!isDetailedView && !searchQuery.trim() && (
                    isItemOpen ? (
                      <ChevronUp className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    )
                  )}
                </button>

                {isItemOpen && (
                  <div className="pb-5 space-y-3.5 animate-in fade-in duration-150">
                    {/* What it is used for */}
                    <div className="rounded-xl bg-indigo-50/60 border border-indigo-100 p-3 flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex gap-2.5 flex-1 min-w-[220px]">
                        <Info className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-800">
                            What It&apos;s For
                          </p>
                          <p className="text-xs sm:text-sm text-indigo-950 leading-relaxed mt-0.5">
                            {item.whatItDoes}
                          </p>
                        </div>
                      </div>
                      {item.goToHref && item.goToLabel && (
                        <Link
                          href={item.goToHref}
                          onClick={() => {
                            if (item.goToHref === '/pos') requestAppFullscreen()
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-indigo-700 transition shrink-0"
                        >
                          <span>{item.goToLabel}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>

                    {/* Step-by-Step Instructions */}
                    {item.steps && item.steps.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                          <ListChecks className="h-4 w-4 text-emerald-600" />
                          <span>Step-by-Step Instructions (How to Use)</span>
                        </div>
                        <ol className="space-y-2">
                          {item.steps.map((stepText, sIdx) => (
                            <li key={sIdx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-black text-emerald-800">
                                {sIdx + 1}
                              </span>
                              <span>{stepText}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {/* Extra Explanation */}
                    {item.answer && (
                      <p className="text-xs sm:text-sm text-zinc-700 leading-relaxed whitespace-pre-line px-1">
                        {item.answer}
                      </p>
                    )}

                    {/* Real Example */}
                    {item.example && (
                      <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 p-3.5 flex gap-2.5">
                        <BookOpen className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800 mb-0.5">
                            Real Shop Example
                          </p>
                          <p className="text-xs text-blue-900 leading-relaxed">{item.example}</p>
                        </div>
                      </div>
                    )}

                    {/* Pro Tip */}
                    {item.tip && (
                      <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3.5 flex gap-2.5">
                        <Lightbulb className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 mb-0.5">
                            Helpful Tip
                          </p>
                          <p className="text-xs text-amber-900 leading-relaxed">{item.tip}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function HelpView() {
  const { user } = useAuth()
  const actualRole = normalizeRole(user?.role)

  const [searchQuery, setSearchQuery] = useState('')
  const [activeCatalogTab, setActiveCatalogTab] = useState<string>('ALL')
  const [isDetailedView, setIsDetailedView] = useState(false)

  useEffect(() => {
    setActiveCatalogTab('ALL')
  }, [actualRole])

  const allowedSectionIds = useMemo(() => {
    return ROLE_ALLOWED_SECTIONS[actualRole] || ROLE_ALLOWED_SECTIONS['Admin']
  }, [actualRole])

  const roleSections = useMemo(() => {
    return helpSections.filter((section) => allowedSectionIds.includes(section.id))
  }, [allowedSectionIds])

  const displayedSections = useMemo(() => {
    if (activeCatalogTab === 'ALL') return roleSections
    return roleSections.filter((s) => s.id === activeCatalogTab)
  }, [roleSections, activeCatalogTab])

  const totalTopics = useMemo(() => roleSections.reduce((sum, s) => sum + s.items.length, 0), [roleSections])

  const matchCount = useMemo(() => {
    if (!searchQuery.trim()) {
      return displayedSections.reduce((sum, s) => sum + s.items.length, 0)
    }
    return displayedSections.reduce((sum, s) => {
      return (
        sum +
        s.items.filter((item) => {
          const hay = `${item.question} ${item.whatItDoes} ${(item.steps || []).join(' ')} ${item.example || ''} ${item.tip || ''}`.toLowerCase()
          return hay.includes(searchQuery.toLowerCase())
        }).length
      )
    }, 0)
  }, [searchQuery, displayedSections])

  const popularPills = useMemo(() => {
    const list: { text: string; query: string; sectionId: string }[] = [
      { text: 'How to ring up POS & Delivery', query: 'POS', sectionId: 'pos' },
      { text: 'How 4-Step Quote -> Print Job works', query: 'Quote', sectionId: 'sales' },
      { text: 'How to find 7,015 customers', query: '7,015', sectionId: 'customers' },
      { text: 'How to use Business Reports & AI Health', query: 'AI Business Teller', sectionId: 'reports' },
      { text: 'How to pay Dagupan Sewers', query: 'Sewers', sectionId: 'purchasing' },
      { text: 'How 10-line pagination works', query: '10 lines', sectionId: 'getting_started' },
    ]
    return list.filter((p) => allowedSectionIds.includes(p.sectionId)).slice(0, 6)
  }, [allowedSectionIds])

  const quickStartCards = [
    {
      title: '1. Counter Checkout & POS',
      desc: 'Barcode scan, Cash / GCash / BDO, discounts, Paid Out & Safe Drop steps',
      tabId: 'pos',
      icon: Receipt,
      color: 'bg-rose-50 text-rose-700 border-rose-200',
    },
    {
      title: '2. Quotes, Orders & Customers',
      desc: 'Turn quotes into orders, send Print Jobs & search 7,015 customers',
      tabId: 'sales',
      icon: ShoppingCart,
      color: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    },
    {
      title: '3. Print Shop, Stock & Sewers',
      desc: '7 print stages, shelf stock counts, branch vans & Dagupan sewer payouts',
      tabId: 'production',
      icon: Layers,
      color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    {
      title: '4. Cash, Z-Read & AI Reports',
      desc: 'Shift drawer closing, 4 accounting buckets, 12 graphs & AI Store Health',
      tabId: 'reports',
      icon: FileBarChart2,
      color: 'bg-blue-50 text-blue-700 border-blue-200',
    },
  ].filter((c) => allowedSectionIds.includes(c.tabId))

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      {/* ── 1. Clean Page Header ──────────────────────────────────── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
              Help Guide &amp; Step-by-Step Training
            </h1>
            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
              How To Use Every Feature
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            Clear step-by-step instructions, real print-shop examples, and everyday tips for using JAPA Global.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setIsDetailedView(false)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
                !isDetailedView
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              )}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Compact View</span>
            </button>
            <button
              type="button"
              onClick={() => setIsDetailedView(true)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
                isDetailedView
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              )}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Expand All Steps</span>
            </button>
          </div>

          <Link
            href="/pos"
            onClick={() => requestAppFullscreen()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 shadow-2xs hover:bg-rose-100 transition active:scale-95"
          >
            <Receipt className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Open POS Counter</span>
          </Link>

          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setActiveCatalogTab('ALL')
              setIsDetailedView(false)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-2xs hover:bg-zinc-50 hover:text-zinc-900 transition"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* ── 2. Quick Jump Training Cards (Replaces old Scope banner) ─ */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {quickStartCards.map((card) => {
          const Icon = card.icon
          const isSelected = activeCatalogTab === card.tabId
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => {
                setActiveCatalogTab(isSelected ? 'ALL' : card.tabId)
                setSearchQuery('')
              }}
              className={cn(
                'flex flex-col justify-between rounded-2xl border bg-white p-4 text-left shadow-2xs transition hover:shadow-md',
                isSelected ? 'ring-2 ring-indigo-500 border-indigo-300' : 'border-zinc-200'
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-black text-zinc-900">{card.title}</p>
                <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border', card.color)}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2 text-xs text-zinc-500 leading-relaxed">{card.desc}</p>
            </button>
          )
        })}
      </div>

      {/* ── 3. Topic Category Filter Tabs ───────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveCatalogTab('ALL')}
          className={cn(
            'rounded-lg px-3 py-1.5 text-xs font-bold transition shadow-2xs',
            activeCatalogTab === 'ALL'
              ? 'bg-blue-600 text-white'
              : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
          )}
        >
          ALL GUIDES <span className="opacity-75">({totalTopics})</span>
        </button>
        {roleSections.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setActiveCatalogTab(s.id)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-bold transition shadow-2xs flex items-center gap-1.5',
              activeCatalogTab === s.id
                ? 'bg-blue-600 text-white'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
            )}
          >
            <span>{s.title.split('/')[0].split('(')[0].trim()}</span>
            <span className="opacity-75">({s.items.length})</span>
          </button>
        ))}
      </div>

      {/* ── 4. Search Bar & Popular Quick Jumps ─────────────────────── */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search any topic or button... (e.g., 'GCash', 'Quote', 'Sewers', 'AI Health', 'Safe Drop', '10 lines')"
            className="w-full rounded-xl border border-zinc-200 bg-white py-3 pl-10 pr-10 text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500 shadow-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {!searchQuery && popularPills.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-zinc-400 flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" /> Quick Jump:
            </span>
            {popularPills.map((pill) => (
              <button
                key={pill.text}
                type="button"
                onClick={() => setSearchQuery(pill.query)}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-sky-50 hover:border-sky-200 hover:text-sky-800 transition shadow-2xs"
              >
                {pill.text}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── 5. 6-Vehicle Delivery & Shipping Visual Reference ───────── */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              6 Delivery Vehicles Supported Across the Shop
            </h3>
            <p className="text-[11px] text-slate-500">
              Available in POS Counter Delivery, Orders &amp; Quotes, Print Job Tickets, Branch Transfers, Supplier Orders, and Paid Out Courier slips.
            </p>
          </div>
          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 border border-indigo-200">
            Dagupan ↔ Manila Logistics
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {DISPATCH_VEHICLES.map((v) => (
            <div key={v.id} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200 text-indigo-600 shadow-2xs">
                <VehicleSvgIcon vehicle={v.id} className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{v.label}</p>
                <p className="text-[10px] text-slate-500 truncate">{v.defaultCourier}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── 6. Step-by-Step Help Sections Accordions ─────────────────── */}
      <div className="space-y-4">
        {matchCount === 0 && searchQuery && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center shadow-xs">
            <HelpCircle className="h-10 w-10 text-zinc-300 mx-auto mb-3" />
            <p className="text-sm font-bold text-zinc-700">No results found for &ldquo;{searchQuery}&rdquo;</p>
            <p className="text-xs text-zinc-400 mt-1">
              Try keywords like &ldquo;POS&rdquo;, &ldquo;GCash&rdquo;, &ldquo;Quote&rdquo;, &ldquo;Sewers&rdquo;, or &ldquo;Reports&rdquo;
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="mt-3 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-200 transition"
            >
              Show All Guides
            </button>
          </div>
        )}

        {displayedSections.map((section) => (
          <HelpSectionCard
            key={section.id}
            section={section}
            searchQuery={searchQuery}
            isDetailedView={isDetailedView}
          />
        ))}
      </div>
    </div>
  )
}
