export type LanguageCode = 'en' | 'am'
export type ThemeMode = 'light' | 'dark'
export type CalendarPreference = 'gregory' | 'ethiopian'

export interface Customer {
  id: string
  name: string
  phone: string
  email: string
  address: string
  visits: number
}

export interface Vehicle {
  id: string
  customer: string
  plate: string
  make: string
  model: string
  year: number
  status: string
}

export interface WorkOrder {
  id: string
  number: string
  customer: string
  vehicle: string
  status: string
  amount: number
  date: string
}

export interface InventoryItem {
  id: string
  name: string
  sku: string
  quantity: number
  minStock: number
  location: string
  price: number
}

export interface Invoice {
  id: string
  invoiceNumber: string
  customer: string
  total: number
  paid: number
  status: string
}
