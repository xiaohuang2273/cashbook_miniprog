export function money(cents = 0): string {
  return (cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function isoToday(): string {
  const now = new Date()
  const offset = now.getTimezoneOffset() * 60_000
  return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

export function monthRange(value = isoToday()): { start: string; end: string; month: string } {
  const month = value.slice(0, 7)
  const [year, index] = month.split('-').map(Number)
  const last = new Date(year, index, 0).getDate()
  return { month, start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` }
}

export function uuid(): string {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`
}

const ICON_ALIASES: Record<string, string> = {
  gamepad: 'gamepad2',
  repeat: 'rotate-ccw',
  'more-horizontal': 'receipt-text',
  briefcase: 'wallet',
}

export const iconPath = (name = 'receipt-text') => `/assets/icons/${ICON_ALIASES[name] || name}.svg`
