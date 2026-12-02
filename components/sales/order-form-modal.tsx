'use client'

import { useState, useEffect, useId, useMemo } from 'react'
import {
  X,
  Plus,
  Trash2,
  FileText,
  User,
  Building,
  DollarSign,
  AlertCircle,
  Loader2,
  Calculator,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { recordCashTransaction } from '@/app/actions/cash'
import { useBranch } from '@/lib/branch-context'
import { Customer } from '@/types/customer'
import { OrderStatus, PaymentStatus, SalesOrder } from '@/types/sales'
import ShippingVehiclePicker from '@/components/ui/shipping-vehicle-picker'
import SearchableSelect from '@/components/ui/searchable-select'

interface OrderFormModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (newOrder: SalesOrder, isEdit?: boolean) => void
  customers: Customer[]
  orderToEdit?: SalesOrder | null
}

interface LineItemDraft {
  id: string
  item_name: string
  quantity: number
  unit_price: number
}

export default function OrderFormModal({
  isOpen,
  onClose,
  onSuccess,
  customers,
  orderToEdit,
}: OrderFormModalProps) {
  const { activeBranchId } = useBranch()
  const defaultBranchId = activeBranchId === 'manila_branch' ? 'manila_branch' : 'dagupan_main'
  const isEditMode = Boolean(orderToEdit)
  const [orderType, setOrderType] = useState<'quotation' | 'sales_order'>('quotation')
  const [orderNumber, setOrderNumber] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [orderStatus, setOrderStatus] = useState<OrderStatus>('Draft')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Pending')
  const [branch, setBranch] = useState(defaultBranchId)
  const [fulfillmentType, setFulfillmentType] = useState<'walk_in' | 'pickup' | 'delivery'>('pickup')
  const [dispatchVehicle, setDispatchVehicle] = useState('motorcycle')
  const [courierName, setCourierName] = useState('')
  const [shippingFee, setShippingFee] = useState('0')
  const [shippingAddress, setShippingAddress] = useState('')
  const [pickupDate, setPickupDate] = useState('')
  const [amountPaidInput, setAmountPaidInput] = useState('0')
  const [estimatedCostInput, setEstimatedCostInput] = useState('0')
  const [lineItems, setLineItems] = useState<LineItemDraft[]>([
    { id: '1', item_name: 'Custom Sublimation Jersey / T-Shirt', quantity: 10, unit_price: 450 },
  ])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: c.id,
        label: c.name,
        sublabel: c.contact_number || c.address || undefined,
        badge: Number(c.total_orders) > 0 ? `${c.total_orders} orders` : undefined,
        searchText: `${c.name} ${c.contact_number || ''} ${c.email || ''}`,
      })),
    [customers]
  )

  // Populate or generate Order/Quotation Number on open
  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null)
      if (orderToEdit) {
        setOrderType(orderToEdit.order_type === 'quotation' ? 'quotation' : 'sales_order')
        setOrderNumber(orderToEdit.order_number)
        setCustomerId(orderToEdit.customer_id || '')
        setOrderStatus(orderToEdit.order_status)
        setPaymentStatus(orderToEdit.payment_status)
        setBranch(
          (orderToEdit.branch || '').toLowerCase().includes('manila')
            ? 'manila_branch'
            : 'dagupan_main'
        )
        setFulfillmentType(orderToEdit.fulfillment_type || 'pickup')
        setDispatchVehicle(orderToEdit.dispatch_vehicle || 'motorcycle')
        setCourierName(orderToEdit.courier_name || '')
        setShippingFee(String(orderToEdit.shipping_fee || 0))
        setShippingAddress(orderToEdit.shipping_address || '')
        setPickupDate(orderToEdit.pickup_date ? orderToEdit.pickup_date.slice(0, 16) : '')
        setAmountPaidInput(String(orderToEdit.amount_paid || 0))
        setEstimatedCostInput(String(orderToEdit.estimated_cost || 0))
        if (orderToEdit.items && orderToEdit.items.length > 0) {
          setLineItems(
            orderToEdit.items.map((it) => ({
              id: it.id || Math.random().toString(),
              item_name: it.item_name,
              quantity: it.quantity,
              unit_price: it.unit_price,
            }))
          )
        } else {
          setLineItems([
            {
              id: '1',
              item_name: 'General Order Services',
              quantity: 1,
              unit_price: orderToEdit.total_amount || 0,
            },
          ])
        }
      } else {
        const prefix = orderType === 'quotation' ? 'QT' : 'SO'
        const datePart = new Date().toISOString().slice(2, 7).replace('-', '')
        const randPart = Math.floor(1000 + Math.random() * 9000)
        setOrderNumber(`${prefix}-${datePart}-${randPart}`)
        setCustomerId('')
        setOrderStatus(orderType === 'quotation' ? 'Draft' : 'Confirmed')
        setPaymentStatus('Pending')
        setBranch(defaultBranchId)
        setFulfillmentType('pickup')
        setDispatchVehicle('motorcycle')
        setCourierName('')
        setShippingFee('0')
        setShippingAddress('')
        setPickupDate('')
        setAmountPaidInput('0')
        setEstimatedCostInput('0')
        setLineItems([
          { id: '1', item_name: 'Custom Sublimation Jersey / Print', quantity: 10, unit_price: 450 },
        ])
      }
    }
  }, [isOpen, orderType, orderToEdit, defaultBranchId])

  if (!isOpen) return null

  // Calculate total amount from line items + shipping
  const itemsSubtotal = lineItems.reduce(
    (sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0),
    0
  )
  const numericShippingFee = fulfillmentType === 'delivery' ? (parseFloat(shippingFee) || 0) : 0
  const totalAmount = itemsSubtotal + numericShippingFee
  const numericEstimatedCost = parseFloat(estimatedCostInput) || 0
  const estimatedProfit = totalAmount - numericEstimatedCost
  const estimatedMarginPct = totalAmount > 0 ? Math.round((estimatedProfit / totalAmount) * 100) : 0

  const handleAddLineItem = () => {
    setLineItems((prev) => [
      ...prev,
      {
        id: Math.random().toString(),
        item_name: '',
        quantity: 1,
        unit_price: 0,
      },
    ])
  }

  const handleRemoveLineItem = (id: string) => {
    if (lineItems.length === 1) return
    setLineItems((prev) => prev.filter((item) => item.id !== id))
  }

  const handleLineItemChange = (
    id: string,
    field: 'item_name' | 'quantity' | 'unit_price',
    value: string | number
  ) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          return { ...item, [field]: value }
        }
        return item
      })
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!orderNumber.trim()) {
      setErrorMessage('Order/Quotation number is required.')
      return
    }

    if (lineItems.length === 0 || !lineItems.some((i) => i.item_name.trim())) {
      setErrorMessage('Please add at least one line item with a description.')
      return
    }

    setIsSubmitting(true)

    try {
      const supabase = createClient()

      // Primary insertion/update with MultiPrint fields
      const selectedCustomerObj = customers.find((c) => c.id === customerId)
      const effectivePaid =
        paymentStatus === 'Paid'
          ? totalAmount
          : paymentStatus === 'Partial'
          ? Math.min(totalAmount, Math.max(0, parseFloat(amountPaidInput) || 0))
          : 0
      const effectiveBalance = Math.max(0, totalAmount - effectivePaid)

      const payload = {
        order_number: orderNumber.trim(),
        customer_id: customerId || null,
        total_amount: totalAmount,
        payment_status: paymentStatus,
        order_status: orderStatus as string,
        branch: branch || 'dagupan_main',
        order_type: orderType === 'quotation' ? 'quotation' : 'sale',
        fulfillment_type: fulfillmentType,
        fulfillment_status:
          orderType === 'quotation'
            ? 'draft'
            : fulfillmentType === 'delivery'
            ? 'pending_dispatch'
            : 'pending_staging',
        payment_terms:
          paymentStatus === 'Paid'
            ? 'full_payment'
            : paymentStatus === 'Partial'
            ? 'custom_deposit'
            : 'pay_on_pickup',
        amount_paid: effectivePaid,
        balance_due: effectiveBalance,
        recipient_name: selectedCustomerObj?.name || null,
        recipient_phone: selectedCustomerObj?.contact_number || null,
        shipping_address: fulfillmentType === 'delivery' ? (shippingAddress || selectedCustomerObj?.address || null) : null,
        courier_name: fulfillmentType === 'delivery' ? (courierName || null) : null,
        shipping_fee: numericShippingFee,
        dispatch_vehicle: fulfillmentType === 'delivery' ? dispatchVehicle : null,
        pickup_date: pickupDate ? new Date(pickupDate).toISOString() : null,
        estimated_cost: numericEstimatedCost,
      }

      let res
      if (isEditMode && orderToEdit) {
        res = await supabase
          .from('sales_orders')
          .update(payload)
          .eq('id', orderToEdit.id)
          .select('*, customers(*)')
          .single()
      } else {
        res = await supabase
          .from('sales_orders')
          .insert([payload])
          .select('*, customers(*)')
          .single()
      }

      // If check constraint fails because 'Approved'/'Invoiced' are not in original schema:
      if (res.error && res.error.code === '23514') {
        const fallbackStatus =
          orderStatus === 'Approved' || orderStatus === 'Invoiced'
            ? 'Confirmed'
            : 'Draft'

        payload.order_status = fallbackStatus
        if (isEditMode && orderToEdit) {
          res = await supabase
            .from('sales_orders')
            .update(payload)
            .eq('id', orderToEdit.id)
            .select('*, customers(*)')
            .single()
        } else {
          res = await supabase
            .from('sales_orders')
            .insert([payload])
            .select('*, customers(*)')
            .single()
        }
      }

      if (res.error) {
        if (res.error.code === '42501') {
          throw new Error(
            'Supabase Row-Level Security blocked this order insert. Run the script "supabase/migrations/03_sales_orders_policies.sql" in your Supabase SQL editor to allow dev access.'
          )
        }
        if (res.error.code === '23505') {
          throw new Error(`An order with number "${orderNumber}" already exists.`)
        }
        throw new Error(res.error.message || 'Failed to save sales order.')
      }

      // Persist itemized rows into sales_order_items (zero-retype foundation)
      const savedOrderId = (res.data as SalesOrder).id
      if (savedOrderId) {
        if (isEditMode) {
          await supabase.from('sales_order_items').delete().eq('sales_order_id', savedOrderId)
        }
        const validItems = lineItems
          .filter((it) => it.item_name.trim())
          .map((it) => ({
            sales_order_id: savedOrderId,
            sku: null,
            item_name: it.item_name.trim(),
            quantity: Math.max(1, Number(it.quantity) || 1),
            unit_price: Number(it.unit_price) || 0,
            discount_amount: 0,
            subtotal: (Math.max(1, Number(it.quantity) || 1)) * (Number(it.unit_price) || 0),
          }))
        if (validItems.length > 0) {
          await supabase.from('sales_order_items').insert(validItems)
        }
      }

      // Attach client-side line items to returned order
      const completeOrder: SalesOrder = {
        ...(res.data as SalesOrder),
        items: lineItems.map((item) => ({
          ...item,
          subtotal: (Number(item.quantity) || 0) * (Number(item.unit_price) || 0),
        })),
      }

      // Cash Management Hook: On new non-quotation order with collected amount, record inflow
      if (!isEditMode && orderType !== 'quotation' && effectivePaid > 0) {
        try {
          const branchId = branch?.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'
          const { data: targetAccount } = await supabase
            .from('cash_accounts')
            .select('id')
            .eq('branch_id', branchId)
            .in('account_type', ['bank_checking', 'vault', 'cash_drawer'])
            .limit(1)
            .maybeSingle()

          const { data: arCat } = await supabase
            .from('cash_categories')
            .select('id')
            .eq('category_name', 'Accounts Receivable Settlement')
            .maybeSingle()

          if (targetAccount?.id && arCat?.id) {
            await recordCashTransaction({
              branchId,
              cashAccountId: targetAccount.id,
              categoryId: arCat.id,
              flowType: 'inflow',
              accountingBucket: 'operating_inflow',
              salesOrderId: savedOrderId,
              dispatchVehicle: fulfillmentType === 'delivery' ? dispatchVehicle : undefined,
              amount: effectivePaid,
              paymentMethod: 'bank_transfer',
              referenceNo: orderNumber,
              sourceModule: 'sales',
              payeeOrPayer: selectedCustomerObj?.name || 'Client Order',
              notes: `Sales Order ${paymentStatus === 'Partial' ? 'Deposit' : 'Settlement'} — Order #${orderNumber}`,
            })
          }
        } catch (cashErr) {
          console.warn('Could not record cash transaction for sales order:', cashErr)
        }
      }

      onSuccess(completeOrder, isEditMode)
      onClose()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An error occurred.'
      setErrorMessage(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
    }).format(val)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto">
      <div
        className="relative my-8 w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4 bg-zinc-50/50">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-zinc-900">
                {isEditMode ? `Edit Order #${orderNumber}` : orderType === 'quotation' ? 'Draft New Quotation' : 'Create Sales Order'}
              </h2>
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                {isEditMode ? 'Edit Mode' : orderType === 'quotation' ? 'Quotation' : 'Sales Order'}
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              {isEditMode ? 'Update customer account, line items, pricing, and fulfillment status.' : 'Configure customer account, itemized line items, pricing, and fulfillment status.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Error Alert */}
        {errorMessage && (
          <div className="mx-6 mt-4 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
            <div className="flex-1 leading-relaxed">
              <p className="font-semibold">Unable to save order</p>
              <p className="mt-0.5">{errorMessage}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Document Type Selector & Order Number */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Document Type
              </label>
              <div className="flex rounded-lg border border-zinc-200 p-1 bg-zinc-50">
                <button
                  type="button"
                  onClick={() => setOrderType('quotation')}
                  className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                    orderType === 'quotation'
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Quotation
                </button>
                <button
                  type="button"
                  onClick={() => setOrderType('sales_order')}
                  className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                    orderType === 'sales_order'
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Sales Order
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Reference Number <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <FileText className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                <input
                  type="text"
                  required
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 py-2 pl-9 pr-3 text-sm text-zinc-900 font-mono focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                />
              </div>
            </div>
          </div>

          {/* Customer Selection & Branch */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Customer / Account <span className="text-red-500">*</span>
              </label>
              <SearchableSelect
                value={customerId}
                onChange={setCustomerId}
                options={customerOptions}
                emptyOptionValue=""
                emptyOptionLabel="Walk-in / General Customer"
                placeholder="Walk-in / General Customer"
                searchPlaceholder="Search customer name or phone…"
                leadingIcon={<User className="h-4 w-4 text-zinc-400" />}
                buttonClassName="rounded-lg border-zinc-300"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Store Branch
              </label>
              <div className="relative">
                <Building className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                <select
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 py-2 pl-9 pr-3 text-sm text-zinc-900 bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                >
                  <option value="dagupan_main">JAPA Dagupan (Main Branch)</option>
                  <option value="manila_branch">JAPA Manila Hub</option>
                </select>
              </div>
            </div>
          </div>

          {/* Order Status & Payment Status */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Order Status
              </label>
              <select
                value={orderStatus}
                onChange={(e) => setOrderStatus(e.target.value as OrderStatus)}
                className="w-full rounded-lg border border-zinc-300 py-2 px-3 text-sm text-zinc-900 bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
              >
                <option value="Draft">Draft (Quotation)</option>
                <option value="Pending">Pending Approval</option>
                <option value="Approved">Approved</option>
                <option value="Invoiced">Invoiced / Billed</option>
                <option value="Confirmed">Confirmed</option>
                <option value="In_Production">In Production</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Payment Status
              </label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="w-full rounded-lg border border-zinc-300 py-2 px-3 text-sm text-zinc-900 bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
              >
                <option value="Pending">Pending (Unpaid)</option>
                <option value="Partial">Partial Payment</option>
                <option value="Paid">Fully Paid</option>
                <option value="Overdue">Overdue</option>
              </select>
            </div>
          </div>

          {/* Fulfillment & MultiPrint Dispatch Mode */}
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Fulfillment Mode</label>
                <div className="flex rounded-lg border border-zinc-200 p-0.5 bg-white">
                  {[
                    { id: 'walk_in', label: 'Walk-in' },
                    { id: 'pickup', label: 'Pickup' },
                    { id: 'delivery', label: 'Delivery' },
                  ].map((ft) => (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => setFulfillmentType(ft.id as typeof fulfillmentType)}
                      className={`flex-1 rounded-md py-1 text-[11px] font-bold transition ${
                        fulfillmentType === ft.id
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'text-zinc-600 hover:bg-zinc-100'
                      }`}
                    >
                      {ft.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Target Pickup / Release</label>
                <input
                  type="datetime-local"
                  value={pickupDate}
                  onChange={(e) => setPickupDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                />
              </div>

              {paymentStatus === 'Partial' ? (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">Downpayment Paid (₱)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amountPaidInput}
                    onChange={(e) => setAmountPaidInput(e.target.value)}
                    className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold text-zinc-900"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">Est. Material/Sewer Cost (₱)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={estimatedCostInput}
                    onChange={(e) => setEstimatedCostInput(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                  />
                </div>
              )}
            </div>

            {fulfillmentType === 'delivery' && (
              <div className="space-y-3 pt-2 border-t border-indigo-100">
                <ShippingVehiclePicker
                  compact
                  value={dispatchVehicle}
                  onChange={setDispatchVehicle}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Delivery address..."
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    className="sm:col-span-2 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      placeholder="Courier"
                      value={courierName}
                      onChange={(e) => setCourierName(e.target.value)}
                      className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900"
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder="SF ₱"
                      value={shippingFee}
                      onChange={(e) => setShippingFee(e.target.value)}
                      className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Line Items Section */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700 flex items-center gap-1.5">
                <Calculator className="h-4 w-4 text-blue-600" />
                Line Items & Pricing
              </h3>
              <button
                type="button"
                onClick={handleAddLineItem}
                className="inline-flex items-center gap-1 rounded-md bg-white border border-zinc-200 px-2.5 py-1 text-xs font-semibold text-blue-700 shadow-xs hover:bg-zinc-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Item
              </button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {lineItems.map((item, index) => {
                const subtotal = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0)
                return (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-lg bg-white p-2.5 border border-zinc-200 shadow-xs"
                  >
                    {/* Item Description */}
                    <div className="flex-1">
                      <input
                        type="text"
                        placeholder="Item name / specifications..."
                        value={item.item_name}
                        onChange={(e) =>
                          handleLineItemChange(item.id, 'item_name', e.target.value)
                        }
                        className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    {/* Quantity */}
                    <div className="w-20">
                      <input
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={item.quantity}
                        onChange={(e) =>
                          handleLineItemChange(
                            item.id,
                            'quantity',
                            Math.max(1, parseInt(e.target.value) || 1)
                          )
                        }
                        className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-900 text-center focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    {/* Unit Price */}
                    <div className="w-28 relative">
                      <span className="absolute left-2 top-1.5 text-xs text-zinc-400">₱</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        placeholder="Price"
                        value={item.unit_price}
                        onChange={(e) =>
                          handleLineItemChange(
                            item.id,
                            'unit_price',
                            parseFloat(e.target.value) || 0
                          )
                        }
                        className="w-full rounded-md border border-zinc-200 py-1.5 pl-5 pr-2 text-xs text-zinc-900 text-right focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    {/* Subtotal */}
                    <div className="w-24 text-right text-xs font-semibold text-zinc-800 self-center">
                      {formatCurrency(subtotal)}
                    </div>

                    {/* Delete button */}
                    <button
                      type="button"
                      disabled={lineItems.length === 1}
                      onClick={() => handleRemoveLineItem(item.id)}
                      className="rounded p-1 text-zinc-400 hover:text-red-600 disabled:opacity-30 self-center"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )
              })}
            </div>

            {/* Total & Margin Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 px-1">
              <div className="text-[11px] text-zinc-500">
                {numericShippingFee > 0 && (
                  <span>Includes +{formatCurrency(numericShippingFee)} Shipping · </span>
                )}
                {numericEstimatedCost > 0 && (
                  <span className={`font-bold ${estimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    Est. Profit: {formatCurrency(estimatedProfit)} ({estimatedMarginPct}% margin)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-zinc-600">Total Order Amount:</span>
                <span className="text-base font-bold text-blue-700">
                  {formatCurrency(totalAmount)}
                </span>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 transition disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 transition disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving Order...
                </>
              ) : (
                `Save ${orderType === 'quotation' ? 'Quotation' : 'Sales Order'}`
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

