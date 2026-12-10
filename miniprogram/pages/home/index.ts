import { request } from '../../services/api'
import { iconPath, isoToday, money, monthRange } from '../../utils/format'
import { getNavMetrics } from '../../utils/layout'

function formatTime(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

Page({
  data: {
    pageTop: getNavMetrics().tabPageTop,
    loading: true, month: '', totals: { income: '0.00', expense: '0.00', balance: '0.00' },
    budget: null as null | { progress: number; remaining: string; over: boolean }, todayItems: [] as any[], todayTotal: '0.00',
  },
  onShow() { this.load() },
  async load() {
    const range = monthRange()
    this.setData({ loading: true, month: `${Number(range.month.slice(5))}月` })
    try {
      const [report, today, bootstrap] = await Promise.all([
        request<any>(`/api/reports?start=${range.start}&end=${range.end}&mode=attribution`),
        request<any>(`/api/transactions?start=${isoToday()}&end=${isoToday()}&sort=date_desc`),
        request<any>('/api/bootstrap'),
      ])
      const categories = new Map<string, any>(bootstrap.categories.map((item: any) => [item.id, item]))
      const decorate = (item: any) => {
        const category = categories.get(item.category_id)
        const sub = item.subcategory_id ? categories.get(item.subcategory_id)?.name : ''
        const desc = item.note || sub || ''
        return {
          ...item,
          amount: money(item.net_amount_cents),
          sign: item.type === 'INCOME' ? '+' : '−',
          category: category?.name || '',
          desc,
          timeText: formatTime(item.created_at),
          icon: iconPath(category?.icon),
          iconBg: `${category?.color || '#FFD84D'}33`,
        }
      }
      const allTodayItems = today.items.map(decorate)
      this.setData({
        loading: false,
        totals: { income: money(report.totals.income_cents), expense: money(report.totals.expense_cents), balance: money(report.totals.balance_cents) },
        budget: report.budget ? {
          progress: Math.min(Math.round(report.budget.progress * 100), 100),
          remaining: money(Math.abs(report.budget.remaining_cents)),
          over: report.budget.remaining_cents < 0,
        } : null,
        todayItems: allTodayItems,
        todayTotal: money(allTodayItems.reduce((sum: number, item: any) => sum + (item.type === 'EXPENSE' ? item.net_amount_cents : 0), 0)),
      })
    } catch (error) {
      this.setData({ loading: false })
      wx.showToast({ title: (error as Error).message, icon: 'none', duration: 3000 })
    }
  },
  add() { wx.navigateTo({ url: '/pages/entry/index' }) },
  openDetail(event: WechatMiniprogram.TouchEvent) { wx.navigateTo({ url: `/pages/detail/index?id=${event.currentTarget.dataset.id}` }) },
  openBudget() { wx.navigateTo({ url: '/pages/budget/index' }) },
  openLedger() { wx.reLaunch({ url: '/pages/ledger/index' }) },
})
