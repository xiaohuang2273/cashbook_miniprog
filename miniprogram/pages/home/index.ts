import { request } from '../../services/api'
import { iconPath, isoToday, money, monthRange } from '../../utils/format'

Page({
  data: {
    loading: true, month: '', totals: { income: '0.00', expense: '0.00', balance: '0.00' },
    budget: null as null | { progress: number; remaining: string }, templates: [] as any[], todayItems: [] as any[], todayTotal: '0.00',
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
      const decorate = (item: any) => ({
        ...item, amount: money(item.net_amount_cents), sign: item.type === 'INCOME' ? '+' : '−',
        category: categories.get(item.category_id)?.name || '', icon: iconPath(categories.get(item.category_id)?.icon),
      })
      const todayItems = today.items.map(decorate)
      this.setData({
        loading: false,
        totals: { income: money(report.totals.income_cents), expense: money(report.totals.expense_cents), balance: money(report.totals.balance_cents) },
        budget: report.budget ? { progress: Math.min(Math.round(report.budget.progress * 100), 100), remaining: money(report.budget.remaining_cents) } : null,
        templates: bootstrap.templates.filter((item: any) => item.is_active).slice(0, 4).map((item: any) => ({
          ...item, amount: item.amount_cents ? money(item.amount_cents) : '未设金额',
          icon: iconPath(categories.get(item.category_id)?.icon), color: categories.get(item.category_id)?.color,
        })),
        todayItems, todayTotal: money(todayItems.reduce((sum: number, item: any) => sum + (item.type === 'EXPENSE' ? item.net_amount_cents : 0), 0)),
      })
    } catch (error) {
      this.setData({ loading: false })
      wx.showToast({ title: (error as Error).message, icon: 'none', duration: 3000 })
    }
  },
  add() { wx.navigateTo({ url: '/pages/entry/index' }) },
  openTemplate(event: WechatMiniprogram.TouchEvent) { wx.navigateTo({ url: `/pages/entry/index?template=${event.currentTarget.dataset.id}` }) },
  openTemplates() { wx.navigateTo({ url: '/pages/templates/index' }) },
  openDetail(event: WechatMiniprogram.TouchEvent) { wx.navigateTo({ url: `/pages/detail/index?id=${event.currentTarget.dataset.id}` }) },
  openBudget() { wx.navigateTo({ url: '/pages/budget/index' }) },
  openLedger() { wx.reLaunch({ url: '/pages/ledger/index' }) },
})
