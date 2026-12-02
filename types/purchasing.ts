export type SupplierType = 'material_supplier' | 'subcontractor' | 'courier' | 'both'

export type PurchaseOrderStatus = 'Draft' | 'Ordered' | 'Partial_Arrived' | 'Arrived' | 'Cancelled'

export type PurchasePaymentStatus = 'Unpaid' | 'Partial' | 'Paid'

export type PurchaseOrderType = 'inventory_restock' | 'subcontractor_job' | 'supplies_expense'

export interface Supplier {
  id: string
  name: string
  contact_person: string | null
  phone: string | null
  email: string | null
  address: string | null
  supplier_type: SupplierType
  category: string | null
  payment_terms: string | null
  branch_id: string | null
  balance_payable: number
  notes: string | null
  is_active: boolean
  created_at: string
}

export interface PurchaseOrderItem {
  id: string
  purchase_order_id: string
  product_id: string | null
  sku: string | null
  item_name: string
  quantity_ordered: number
  quantity_received: number
  unit_cost: number
  subtotal: number
}

export interface PurchaseOrder {
  id: string
  po_number: string
  supplier_id: string | null
  supplier_name: string
  branch_id: string
  job_order_id: string | null
  po_type: PurchaseOrderType
  status: PurchaseOrderStatus
  payment_status: PurchasePaymentStatus
  subtotal: number
  shipping_fee: number
  total_amount: number
  amount_paid: number
  dispatch_vehicle: string | null
  courier_name: string | null
  expected_date: string | null
  received_at: string | null
  notes: string | null
  created_by_name: string | null
  created_at: string
  items?: PurchaseOrderItem[]
  suppliers?: Supplier | null
}
