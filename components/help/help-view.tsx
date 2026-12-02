'use client'

import { useState, useMemo, useEffect } from 'react'
import Link from 'next/link'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import {
  Search,
  Package,
  ShoppingCart,
  Wallet,
  DollarSign,
  Layers,
  ArrowLeftRight,
  Users,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Info,
  BookOpen,
  Lightbulb,
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  UserCheck,
  RefreshCw,
  Receipt,
  Eye,
  SlidersHorizontal,
  X,
  ShoppingBag,
} from 'lucide-react'
import { DISPATCH_VEHICLES, VehicleSvgIcon } from '@/components/ui/shipping-vehicle-picker'
import { useAuth } from '@/lib/auth-context'
import { cn } from '@/lib/utils'

interface HelpItem {
  question: string
  answer: string
  example?: string
  tip?: string
}

interface HelpSection {
  id: string
  title: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  color: 'rose' | 'amber' | 'emerald' | 'teal' | 'indigo' | 'violet' | 'blue' | 'cyan'
  items: HelpItem[]
}

// ── Role-to-Section Mapping ──────────────────────────────────────────────────
// Each role only sees documentation for the modules they have permissions for.
const ROLE_ALLOWED_SECTIONS: Record<string, string[]> = {
  Admin: ['pos', 'cash', 'financials', 'reports', 'sales', 'customers', 'production', 'inventory', 'transfers', 'purchasing'],
  Manager: ['pos', 'cash', 'reports', 'sales', 'customers', 'production', 'inventory', 'transfers', 'purchasing'],
  Cashier: ['pos', 'customers'],
  Inventory: ['inventory', 'transfers', 'purchasing', 'production'],
  Staff: ['production', 'inventory'],
}

const ROLE_INFO: Record<string, { label: string; badgeClass: string; desc: string }> = {
  Admin: {
    label: 'Administrator (Full Store Access)',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    desc: 'Full access to Front Desk (Home Overview, Orders, Customers), Print Shop & Stock, Cash & Bank, Profit & Reports, and Activity History.',
  },
  Manager: {
    label: 'Store Manager',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
    desc: 'Showing guides for POS Counter, Orders & Quotes, Customers, Cash & Bank, Print Jobs, Products & Stock, and Suppliers & Transfers.',
  },
  Cashier: {
    label: 'Cashier / POS Counter',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    desc: 'Showing guides tailored for walk-in checkout, barcode scanning, discounts, customer rewards lookup, and cash drawer counts.',
  },
  Inventory: {
    label: 'Inventory Specialist',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    desc: 'Showing guides for Products & Stock counts (S_avail), supplier restocking, and Dagupan–Manila Branch Transfers.',
  },
  Staff: {
    label: 'Print Shop & Production Staff',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-300',
    desc: 'Showing guides for Print Jobs workflow stages and shop materials stock.',
  },
}

function normalizeUserRole(rawRole: string | undefined | null): string {
  if (!rawRole) return 'Admin'
  if (rawRole === 'Production_Staff' || rawRole === 'Staff') return 'Staff'
  if (rawRole === 'Store_Manager' || rawRole === 'Manager') return 'Manager'
  if (rawRole === 'Cashier') return 'Cashier'
  if (rawRole === 'Inventory') return 'Inventory'
  if (rawRole === 'Admin' || rawRole === 'Accountant') return 'Admin'
  return 'Admin'
}

const helpSections: HelpSection[] = [
  {
    id: 'pos',
    title: 'POS / Cashier Terminal',
    description: 'How to process walk-in retail sales, receive payments, and print receipts.',
    icon: ShoppingCart,
    color: 'rose',
    items: [
      {
        question: 'Where does the money go when a cashier processes a sale?',
        answer: 'Every completed POS transaction automatically credits the active branch’s primary Cash Drawer container. In the database, a transaction record is created with flow_type="inflow", source_module="pos", and payment_method="cash" (or "gcash", etc.). At the end of the shift, the cash in the drawer is reconciled against these records.',
        example: 'A customer buys 2 Caps for ₱500 total cash. The POS creates a cash_transactions row for +₱500 tied to "Main Register Drawer (Dagupan)" and updates the drawer balance.',
        tip: 'Cashiers do not touch the main store vault directly. All drawer cash over the float ceiling is moved via a Safe Drop.',
      },
      {
        question: 'What is a "Safe Drop" in the POS?',
        answer: 'A Safe Drop is an operational transfer of excess physical cash from the front cashier drawer to the store manager safe. It reduces cash risk at the front desk.',
        example: 'The cashier drawer has ₱18,500. The ceiling is ₱5,000. The cashier clicks "Safe Drop", enters ₱13,000, and hands the envelope to the Manager. The manager accepts the drop in Cash Management.',
        tip: 'Pending safe drops will show in the Cash Management dashboard until approved by a Manager.',
      },
      {
        question: 'How do I use a Barcode Scanner with the POS?',
        answer: 'Ensure your barcode scanner is plugged in and recognized as a USB Keyboard (HID). On the POS screen, simply point the scanner at the item tag and pull the trigger. The POS automatically detects the barcode string, looks up the SKU, and increments the cart quantity by 1 with an audio chime.',
        tip: 'If scanning fails, type the SKU or product name directly into the search bar at the top of the POS window.',
      },
      {
        question: 'Why does an item show "Price TBD" on the POS?',
        answer: 'Items with a retail_price of ₱0.00 or NULL in the catalog display "Price TBD" (Price To Be Determined). When added to the cart, the cashier will be prompted to enter the approved selling price before checkout can proceed.',
        example: 'A custom sublimation jersey without fixed price is scanned. The cashier enters ₱350 as instructed by the job quotation.',
      },
      {
        question: 'How do I apply Senior Citizen or PWD discounts?',
        answer: 'In the POS cart footer, click the "Discount" selector. Choose "Senior/PWD (20%)" or "Special Promo". The system recalculates VAT exemption and deducts 20% from eligible retail items. The customer OSCA/PWD ID number should be entered in the receipt note.',
      },
      {
        question: 'What happens if the register is short or over at the end of the day?',
        answer: 'At shift close, the cashier performs a Drawer Reconciliation. Use the built-in PHP Bill & Coin Denomination Counter (₱1,000 down to ₱1 coins + loose change) to count physical cash. Click "Sync Shift Totals" to auto-pull that shift’s inflows and outflows from the ledger. Any discrepancy is logged as "Cash Shortage" or "Cash Overage" for manager review.',
      },
      {
        question: 'How do the 6 Delivery Dispatch Vehicles & Shipping Fees work at POS?',
        answer: 'When you switch Order Type to "Delivery", you can pick from 6 visual dispatch vehicles matching MultiPrint logistics:\n• Motorcycle (Lalamove / Grab Bike)\n• Sedan / Car (Bulk Apparel Box)\n• Delivery Van (Corporate / Event Drop)\n• Light Truck (Cargo / Heavy Tarpaulin)\n• Provincial Bus (Partas / Victory Liner Dagupan–Manila)\n• Express Courier (J&T / LBC / JRS)\nEntering a Shipping Fee automatically adds it to the Grand Total on the receipt.',
      },
      {
        question: 'How do I record Paid Out (Cash Out) from the POS Cash Drawer?',
        answer: 'Click the pink "Paid Out / In" button at the top of POS or "Till In/Out" in Cash & Bank. Choose from 1-tap JAPA presets including Courier SF, Subcontractor / Sewer Fees (Somera, Daisy, Liza), Staff Cash Advance, Materials & Supplies, Transportation, Staff Meals, BDO Bank Deposit, or Owner / Mam Bel Draw.',
        tip: 'BDO Bank Deposits and Owner Draws recorded here are automatically excluded from Store Operating Expenses so your monthly profit margin stays accurate.',
      },
    ],
  },
  {
    id: 'inventory',
    title: 'Products & Stock',
    description: 'Shelf counts (S_avail, S_res, S_audit), reorder levels, and 20-row table paging.',
    icon: Package,
    color: 'emerald',
    items: [
      {
        question: 'What is S_avail, S_res, and S_audit?',
        answer: 'These are the three shelf count numbers in JAPA:\n• S_avail (Available on Shelves): Units ready to sell at POS or use on a new Print Job.\n• S_res (Reserved Stock): Units already set aside for a confirmed Order or Print Job.\n• S_audit (Physical Audit Discrepancy): Difference found after a manual shelf count.',
        example: 'If you have 100 Black Shirts on shelf and 30 are reserved for a confirmed printing job, S_avail is 70 and S_res is 30.',
        tip: 'Never sell items when S_avail is 0, even if physical boxes exist — those shirts may already belong to an active job!',
      },
      {
        question: 'What is the difference between Product and SKU?',
        answer: '• Product: The style or item line (e.g., "Acid Wash Bucket Hat").\n• SKU (Stock-Keeping Unit): The unique barcode/item code for an exact color and size (e.g., "CAP-BUCKET-ACID-BLK-MD").\nEach SKU tracks its own shelf quantity, cost price, and barcode.',
      },
      {
        question: 'How do Reorder Levels and Low Stock Alerts work?',
        answer: 'Each SKU has a minimum "Reorder Level" (default is 10 units). Whenever S_avail drops to or below that limit, it shows an amber "Low Stock" badge and appears in your Home Overview alerts.',
        tip: 'Click the Pencil (Edit) icon on any item inside Products & Stock to change its reorder alert threshold.',
      },
      {
        question: 'How many rows do tables show per page?',
        answer: 'Every table across Products & Stock, Customers, Orders & Quotes, Print Jobs, Suppliers & Transfers, Cash & Bank, Profit & Reports, and Activity History displays up to 20 lines per page with Prev / Next / page number controls so you never have to scroll endlessly.',
      },
      {
        question: 'How do Dagupan Main and Manila Hub keep separate stock?',
        answer: 'Each branch keeps its own shelf count in `inventory_stock`. Use the Store Switcher in the top bar to switch between Dagupan Main, Manila Hub, or All Branches combined.',
      },
    ],
  },
  {
    id: 'cash',
    title: 'Cash & Bank',
    description: 'Cash drawers, Safe Drops, Money In receipts, Paid Out slips, and shift closing counts.',
    icon: Wallet,
    color: 'amber',
    items: [
      {
        question: 'What is the Cash Drawer & Vault Hierarchy?',
        answer: 'Cash is grouped into 4 clear tiers:\n• Level 1: Front Counter Cash Drawer / Register Till.\n• Level 2: Manager Safe (intermediate drop safe in back office).\n• Level 3: Store Vault (main secure safe for reserves).\n• Level 4: Bank Account / E-Wallet / Petty Cash (BDO, GCash, Maya, etc.).',
        tip: 'You can add, edit, or archive any cash container using the Pencil and Trash buttons on each card.',
      },
      {
        question: 'What are Money In Receipts and Paid Out Slips?',
        answer: '• Money In Receipt: Records cash received outside direct POS checkout (e.g. customer downpayments, balance payments, or drawer top-ups).\n• Paid Out Slip: Records money paid out of the drawer or bank (e.g. sewer payouts, Lalamove riders, utilities, supplies, BDO deposits, or owner draws).',
      },
      {
        question: 'Can I delete a cash container with existing transactions?',
        answer: 'To keep your cash totals accurate, containers that already have history are safely "Archived" instead of erased, so historical shift reports stay balanced.',
      },
      {
        question: 'How do I add a new Cash or Bank Account (e.g. Maya or BDO Checking)?',
        answer: 'In Cash & Bank, click "+ New Cash Account" at the top right, choose the account type (Cash, Bank Account, or E-Wallet), pick a branch, and enter its starting balance.',
      },
      {
        question: 'What are the 4 Accounting Buckets (and why are BDO Deposits & Owner Draws separated)?',
        answer: 'Every cash entry falls into 4 plain buckets so store profit stays accurate:\n1. Operating Inflow (+): POS sales & customer balance payments.\n2. Operating Outflow (-): True store costs (Sewers, Couriers, Materials, Staff Cash Advances, Utilities, Food, Transport).\n3. Treasury Transfer: Moving money between your own accounts (Cash Drawer -> BDO Bank Deposit or Bank -> Drawer). It is NOT counted as a store expense!\n4. Owner / Executive Draw: Cash taken out by the owner (e.g. Mam Bel Draw). Tracked in your Cashflow Waterfall, separated from store costs.',
        example: 'If Dagupan earns ₱879k inflows, spends ₱551k on true store costs, deposits ₱189k to BDO, and logs ₱154k owner draws, true Store Profit is +₱328k (37.4% margin).',
      },
      {
        question: 'How do I read the 10 Monthly Cashflow Graphs & Printable Reports?',
        answer: 'Open the "Analytics & Monthly Z-Read" tab in Cash & Bank, or open Profit & Reports -> Profit Summary & Charts. Use the Monthly Filter Bar (Monthly / 3M / 6M / All Time / Custom + Dagupan / Manila) to inspect Cashflow Waterfall, Daily Cash In vs Store Costs, Multi-Month Trend, Expense Breakdown, Top Sewers, Peak Hours, Unpaid Balances, and Shift Z-Read logs.',
      },
      {
        question: 'How do I import a MultiPrint or POS Cashflow CSV file?',
        answer: 'In Cash & Bank, click the green "Import CSV" button, upload your POS daily drawer CSV, review the preview summary and duplicate check, and import cleanly.',
      },
    ],
  },
  {
    id: 'financials',
    title: 'Profit & Reports',
    description: 'Easy monthly view of Sales Income, Shop Expenses, and Net Store Profit.',
    icon: DollarSign,
    color: 'teal',
    items: [
      {
        question: 'Where can I see the profit my shop earned?',
        answer: 'Open "Profit & Reports" from the sidebar (Money & Reports section). You will see:\n1. Sales Income: All paid orders and POS sales.\n2. Material Costs: Wholesale cost of blank apparel and printing materials sold.\n3. Shop Expenses: Utilities, sewer payouts, riders, supplies, and staff cash advances (excluding BDO deposits & owner draws).\n4. Net Operating Profit: Sales Income minus Shop Costs.',
      },
      {
        question: 'What is the AI Business Health Rating?',
        answer: 'Shown on Home Overview and Profit & Reports on a 0–100 scale:\n• 75–100 (Green): Strong profit margins and healthy cash.\n• 50–74 (Yellow): Break-even — watch expenses closely.\n• 0–49 (Red): Expenses exceeded income for the selected period.',
      },
      {
        question: 'Are walk-in POS sales included in Profit & Reports?',
        answer: 'Yes! Both counter POS sales and custom Orders & Quotes flow automatically into Profit & Reports without double-counting.',
      },
      {
        question: 'How do I filter Profit & Reports by month or branch?',
        answer: 'At the top of Profit Summary & Charts (and Home Overview), use the Monthly Filter Bar to switch between Monthly, Last 3 Months, Last 6 Months, Custom Dates, or All Time, and toggle between Dagupan Main, Manila Hub, or All Branches.',
      },
    ],
  },
  {
    id: 'reports',
    title: 'Business Reports & AI Health',
    description: 'AI Store Health Doctor (0–100 Grade), Daily/Weekly/Monthly/Yearly reports, 12 graphs & comparisons.',
    icon: DollarSign,
    color: 'blue',
    items: [
      {
        question: 'What does the AI Business Teller & Store Health Doctor do?',
        answer: 'At the top of Business Reports (/reports), the AI Teller checks 6 vital shop pillars (Profitability, Sales Growth, Cost Control, Cash Reserve Runway, Collections/AR, and Shop & Drawer Accuracy) to score your store 0–100 (Grade A+ to D), explains your performance in plain English (including "For every ₱100 earned"), flags risks, and suggests smart next moves.',
      },
      {
        question: 'How do I view Daily, Weekly, Monthly, or Yearly Business Reports & Comparisons?',
        answer: 'Open "Business Reports" under Money & Reports in the sidebar. Pick Daily (hour-by-hour), Weekly (Mon–Sun), Monthly (day-by-day + Week 1–5 pace), or Yearly (Jan–Dec), choose Dagupan Main / Manila Hub / All Branches, and keep "Compare: ON" to compare vs Previous Period, Same Weekday Last Month, Last Year, Dagupan vs Manila, or Custom Period B across all 12 graphs (Waterfall, Cumulative Pace, Rush Hours Heatmap, AR Aging, Shift Z-Reads, Top Items/Customers/Sewers, and Inventory Valuation).',
      },
      {
        question: 'How do I download or print a report?',
        answer: 'Click "Download CSV" to export the Scorecard, Time Breakdown, and Expense Categories for Excel, or click "Print / PDF" for a clean print layout.',
      },
    ],
  },
  {
    id: 'sales',
    title: 'Orders & Quotes (Zero-Retype)',
    description: 'Create price quotes, convert to confirmed orders, send Print Jobs, and collect balances.',
    icon: Receipt,
    color: 'cyan',
    items: [
      {
        question: 'How does the 4-Step MultiPrint flow work (Quote -> Order -> Print Job -> Paid)?',
        answer: 'You never retype customer or item details:\n1. Draft a Quote at POS Counter or Orders & Quotes (quotes do NOT deduct stock).\n2. Click "Convert to Order" to confirm the order and reserve stock.\n3. Click "Send to Job Order" to create a Print Job ticket automatically.\n4. When the shop marks the Print Job "Ready" or "Done", the Order updates automatically — then click "Collect Balance" when the customer pays Cash, GCash, or BDO.',
      },
      {
        question: 'How do I check profit margin while making a quote?',
        answer: 'Inside the Create / Edit Order form, enter Estimated Material & Sewer Cost alongside the selling price and delivery fee. The bottom bar shows Estimated Profit (₱) and Margin (%) before saving.',
      },
    ],
  },
  {
    id: 'customers',
    title: 'Customers & Rewards (7,015+ Profiles)',
    description: 'Search 7,015 Dagupan & Manila customers, rewards points, credit limits, and unpaid balances.',
    icon: Users,
    color: 'indigo',
    items: [
      {
        question: 'How do I find an imported customer from Customer Management.xlsx?',
        answer: 'Open "Customers" under Front Desk in the sidebar. All 7,015 customer profiles (3,397 Dagupan Main + 3,618 Manila Hub) are loaded with fast server-side search and 20 rows per page. Switch between Dagupan Main, Manila Hub, or All Customers using the branch filter pills, or type a name, phone number, or email.',
      },
      {
        question: 'How do loyalty points and customer balances work?',
        answer: 'Every customer shows their accumulated Rewards Points (from MultiPrint exports + new orders), Total Spent, Total Visits, and Unpaid Balance. Inside POS Counter you can also select an existing customer or quick-add a new walk-in client without leaving checkout.',
      },
    ],
  },
  {
    id: 'production',
    title: 'Print Jobs & Shop Floor',
    description: 'Step-by-step tracking from artwork check and printing to finishing and pickup.',
    icon: Layers,
    color: 'violet',
    items: [
      {
        question: 'What are the stages of a Print Job ticket?',
        answer: 'Every custom job moves smoothly across the shop board:\n1. Artwork Approval -> 2. Film / Pre-Press -> 3. Blank Prep -> 4. Printing / Pressing -> 5. QC / Curing -> 6. Folding & Packing -> 7. Ready for Pickup / Delivery.',
      },
      {
        question: 'How do Print Jobs update Orders and Track Sewer Costs?',
        answer: 'Enter Material Cost and Sewer Cost right inside any Print Job ticket and print the routing slip (with the selected Delivery Vehicle). Moving a job to "Ready" or "Done" automatically marks the linked Sales Order Ready / Delivered.',
      },
    ],
  },
  {
    id: 'transfers',
    title: 'Branch Transfers',
    description: 'Send shirts and supplies safely between Dagupan Main and Manila Hub.',
    icon: ArrowLeftRight,
    color: 'blue',
    items: [
      {
        question: 'How do I send stock between Dagupan and Manila?',
        answer: 'Open "Suppliers & Transfers" -> "Branch Stock Transfers" tab (or click "Branch Transfers" from Products & Stock) -> click "+ New Transfer Request" -> pick Source & Destination Branch -> pick one of the 6 Delivery Vehicles (Motorcycle, Car, Van, Truck, Provincial Bus, Express Courier), add products -> Dispatch & Confirm Receipt.',
      },
      {
        question: 'What is In-Transit stock?',
        answer: 'Stock that has left the sending store but has not been confirmed at the receiving store yet. It prevents items from being double-sold while riding on a delivery van or bus.',
      },
    ],
  },
  {
    id: 'purchasing',
    title: 'Suppliers & Dagupan Sewers',
    description: 'Order stock from suppliers, auto-update average item cost, and pay Dagupan sewers.',
    icon: ShoppingBag,
    color: 'cyan',
    items: [
      {
        question: 'How do I pay Dagupan Sewers (Somera, Daisy, Ate Liza, Lyn Vidal, Claire)?',
        answer: 'Open "Suppliers & Transfers" from the sidebar -> click "+ Sewer Job Payout" (or use Paid Out -> Subcontractor / Sewer Fees at the POS drawer). Pick the sewer, enter pieces & rate, and click "Receive & Pay" to log the payout straight from your Cash Drawer or BDO Bank.',
      },
      {
        question: 'What happens when I click "Receive & Pay" on a Supplier Order?',
        answer: 'Receiving a supplier order adds the delivered items directly into that branch\'s stock count, updates the weighted-average cost price automatically, and posts the payment (or adds it to Open Supplier Bills if paid on terms).',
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
  const [isOpen, setIsOpen] = useState(false)
  const [openItem, setOpenItem] = useState<number | null>(null)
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
    ? section.items.filter(
      (item) =>
        item.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.answer.toLowerCase().includes(searchQuery.toLowerCase())
    )
    : section.items

  if (searchQuery.trim() && filteredItems.length === 0) return null

  const isSectionExpanded = isDetailedView || (searchQuery.trim() ? true : isOpen)

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white shadow-xs overflow-hidden transition hover:border-zinc-300">
      {/* Section Header */}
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
            {filteredItems.length} topics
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

      {/* FAQ Items */}
      {isSectionExpanded && (
        <div className="border-t border-zinc-100 divide-y divide-zinc-100 bg-zinc-50/30">
          {filteredItems.map((item, idx) => {
            const isItemOpen = isDetailedView || openItem === idx
            return (
              <div key={idx} className="px-5 transition hover:bg-white">
                <button
                  type="button"
                  onClick={() => !isDetailedView && setOpenItem(openItem === idx ? null : idx)}
                  className="w-full flex items-center justify-between gap-3 py-3.5 text-left"
                >
                  <span className="text-sm font-bold text-zinc-900">{item.question}</span>
                  {!isDetailedView && (
                    isItemOpen ? (
                      <ChevronUp className="h-4 w-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-zinc-400 shrink-0" />
                    )
                  )}
                </button>

                {isItemOpen && (
                  <div className="pb-4 space-y-3 animate-in fade-in duration-150">
                    {/* Answer */}
                    <div className="flex gap-2.5">
                      <Info className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                      <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-line">{item.answer}</p>
                    </div>

                    {/* Example */}
                    {item.example && (
                      <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 p-3.5 flex gap-2.5">
                        <BookOpen className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800 mb-0.5">Real Example</p>
                          <p className="text-xs text-blue-900 leading-relaxed">{item.example}</p>
                        </div>
                      </div>
                    )}

                    {/* Tip */}
                    {item.tip && (
                      <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3.5 flex gap-2.5">
                        <Lightbulb className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 mb-0.5">Pro Tip</p>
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
  const currentActualRole = normalizeUserRole(user?.role)
  const [selectedRoleView, setSelectedRoleView] = useState<string>(currentActualRole)
  const [activeCatalogTab, setActiveCatalogTab] = useState<string>('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [isDetailedView, setIsDetailedView] = useState(false)

  // Sync state if user loads late
  useEffect(() => {
    if (user?.role) {
      setSelectedRoleView(normalizeUserRole(user.role))
    }
  }, [user])

  const isAdmin = currentActualRole === 'Admin'
  const activeRoleInfo = ROLE_INFO[selectedRoleView] || ROLE_INFO['Admin']

  // Filter sections allowed for this role
  const allowedSectionIds = useMemo(() => {
    return ROLE_ALLOWED_SECTIONS[selectedRoleView] || ROLE_ALLOWED_SECTIONS['Admin']
  }, [selectedRoleView])

  const roleSections = useMemo(() => {
    return helpSections.filter((section) => allowedSectionIds.includes(section.id))
  }, [allowedSectionIds])

  // Further filter by active module catalog tab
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
        s.items.filter(
          (item) =>
            item.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
            item.answer.toLowerCase().includes(searchQuery.toLowerCase())
        ).length
      )
    }, 0)
  }, [searchQuery, displayedSections])

  // Contextual popular search pills based on user's active role
  const popularPills = useMemo(() => {
    const list: { text: string; sectionId: string }[] = [
      { text: 'How do I find our 7,015 customers?', sectionId: 'customers' },
      { text: 'How do the 6 Delivery Vehicles work?', sectionId: 'pos' },
      { text: 'What are the 4 Accounting Buckets?', sectionId: 'cash' },
      { text: 'How do I pay Dagupan Sewers?', sectionId: 'purchasing' },
      { text: 'How many rows are shown per page?', sectionId: 'inventory' },
      { text: 'How is store profit calculated?', sectionId: 'financials' },
    ]
    return list.filter((p) => allowedSectionIds.includes(p.sectionId)).slice(0, 6)
  }, [allowedSectionIds])

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      {/* ── 1. Page Header (MultiPrint Plain-English Style) ── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
              Help Guide
            </h1>
            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
              Quick Start &amp; Workflows
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold border ${activeRoleInfo.badgeClass}`}>
              {activeRoleInfo.label}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            Plain-English guides for counter POS, customers, orders, print jobs, cash drawers, and monthly profit reports.
          </p>
        </div>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center gap-2">
          {/* View Toggle: Standard View vs Detailed View (identical to Inventory) */}
          <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setIsDetailedView(false)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
                !isDetailedView
                  ? 'bg-zinc-900 text-white shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              )}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Standard View</span>
            </button>
            <button
              type="button"
              onClick={() => setIsDetailedView(true)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
                isDetailedView
                  ? 'bg-zinc-900 text-white shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              )}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Detailed View</span>
            </button>
          </div>

          {/* Quick link to POS */}
          <Link
            href="/pos"
            onClick={() => requestAppFullscreen()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 shadow-2xs hover:bg-rose-100 transition active:scale-95"
            title="Launch Cashier POS"
          >
            <Receipt className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">🛒 Cashier POS</span>
          </Link>

          {/* Reset Filters */}
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setActiveCatalogTab('ALL')
              setIsDetailedView(false)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-2xs hover:bg-zinc-50 hover:text-zinc-900 transition"
            title="Reset Filters"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* ── 2. Stat Cards Row (Exact 4-Card layout matching Multi-Store Inventory) ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Total Guides */}
        <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-start justify-between">
            <div className="min-w-0 flex-1 pr-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 truncate">
                AVAILABLE GUIDES
              </p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl truncate">
                {totalTopics}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs bg-indigo-600">
              <BookOpen className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 border-t border-zinc-100 pt-3">
            <p className="text-xs text-zinc-500 truncate">Tailored for {activeRoleInfo.label}</p>
          </div>
        </div>

        {/* Card 2: Modules Covered */}
        <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-start justify-between">
            <div className="min-w-0 flex-1 pr-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 truncate">
                AUTHORIZED MODULES
              </p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl truncate">
                {roleSections.length}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs bg-emerald-600">
              <Layers className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 border-t border-zinc-100 pt-3">
            <p className="text-xs text-zinc-500 truncate">Operational workflows in your sidebar</p>
          </div>
        </div>

        {/* Card 3: Security Permission */}
        <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-start justify-between">
            <div className="min-w-0 flex-1 pr-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 truncate">
                SECURITY ROLE
              </p>
              <p className="mt-2 text-lg font-bold tracking-tight text-zinc-900 sm:text-2xl truncate">
                {selectedRoleView}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs bg-amber-500">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 border-t border-zinc-100 pt-3">
            <p className="text-xs text-zinc-500 truncate">Role-Based Access Control Active</p>
          </div>
        </div>

        {/* Card 4: Search Matches */}
        <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-start justify-between">
            <div className="min-w-0 flex-1 pr-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 truncate">
                MATCHING TOPICS
              </p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl truncate">
                {matchCount}
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs bg-rose-600">
              <HelpCircle className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 border-t border-zinc-100 pt-3">
            <p className="text-xs text-zinc-500 truncate">
              {searchQuery ? `Filtered by "${searchQuery}"` : 'All topics accessible'}
            </p>
          </div>
        </div>
      </div>

      {/* ── 3. Active Workspace Scope & Role Preview Banner (Matching Dashboard Advisor) ── */}
      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/90 via-white to-blue-50/90 p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-600/20">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-zinc-900">Active Workspace Scope:</span>
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold border ${activeRoleInfo.badgeClass}`}>
                {activeRoleInfo.label}
              </span>
            </div>
            <p className="text-xs text-zinc-600 mt-0.5">{activeRoleInfo.desc}</p>
          </div>
        </div>

        {/* Admin Role Selector Preview */}
        {isAdmin && (
          <div className="flex items-center gap-1.5 bg-white border border-indigo-200 p-1 rounded-xl text-xs font-semibold shadow-2xs self-start lg:self-auto shrink-0">
            <span className="px-2 text-[10px] text-zinc-400 font-bold uppercase">Role View:</span>
            {(['Admin', 'Manager', 'Cashier', 'Inventory', 'Staff'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setSelectedRoleView(r)
                  setActiveCatalogTab('ALL')
                }}
                className={`rounded-lg px-2.5 py-1 transition ${selectedRoleView === r
                  ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                  }`}
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── 4. Category Tabs Bar (Matching Multi-Store Inventory CATALOG_TABS) ── */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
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
          ALL <span className="opacity-75">({totalTopics})</span>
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
            <span>{s.title.split('/')[0].split('&')[0].trim().toUpperCase()}</span>
            <span className="opacity-75">({s.items.length})</span>
          </button>
        ))}
      </div>

      {/* ── 5. Search Bar & Popular Suggestion Pills ── */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${activeRoleInfo.label} topics... (e.g., 'Safe Drop', 'stock', 'barcode', 'discounts')`}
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

        {/* Popular Suggestion Pills */}
        {!searchQuery && popularPills.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-zinc-400">Popular:</span>
            {popularPills.map((pill) => (
              <button
                key={pill.text}
                type="button"
                onClick={() => setSearchQuery(pill.text.replace(/^What is |^How is |^Where does |^How do /i, '').replace('?', '').trim())}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-sky-50 hover:border-sky-200 hover:text-sky-800 transition shadow-2xs"
              >
                {pill.text}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── 5B. MultiPrint 6-Vehicle Dispatch & Delivery Modes Reference ── */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              MultiPrint 6-Vehicle Dispatch &amp; Shipping Modes
            </h3>
            <p className="text-[11px] text-slate-500">
              Available across POS Delivery, Sales Quotes &amp; Orders, Job Tickets, Stock Transfers, Purchasing POs, and Drawer Courier Paid Outs.
            </p>
          </div>
          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 border border-indigo-200">
            Dagupan &amp; Manila Logistics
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

      {/* ── 6. Help Sections Accordions Grid ── */}
      <div className="space-y-4">
        {matchCount === 0 && searchQuery && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center shadow-xs">
            <HelpCircle className="h-10 w-10 text-zinc-300 mx-auto mb-3" />
            <p className="text-sm font-bold text-zinc-700">No results found for &ldquo;{searchQuery}&rdquo;</p>
            <p className="text-xs text-zinc-400 mt-1">Try keywords matching your role: &ldquo;barcode&rdquo;, &ldquo;stock&rdquo;, or &ldquo;cash&rdquo;</p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="mt-3 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-200 transition"
            >
              Reset Search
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
