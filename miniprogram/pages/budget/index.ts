import { request } from '../../services/api'
import { isoToday, money } from '../../utils/format'
import { getNavMetrics } from '../../utils/layout'

const nav = getNavMetrics()

Page({
  data: { headerTop: nav.headerTop, headerHeight: nav.headerHeight, month: isoToday().slice(0,7), total: null as any, categories: [] as any[] },
  onShow() { this.load() },
  async load() {
    try {
      const [budgets, bootstrap, report] = await Promise.all([request<any[]>(`/api/budgets?month=${this.data.month}`), request<any>('/api/bootstrap'), request<any>(`/api/reports?start=${this.data.month}-01&end=${this.monthEnd()}&mode=attribution`)])
      const total = budgets.find(x => x.scope === 'TOTAL')
      const byCategory = new Map(budgets.filter(x => x.scope === 'CATEGORY').map(x => [x.category_id, x]))
      const spent = new Map(report.categories.map((x: any) => [x.category_id, x.amount_cents]))
      const categories = bootstrap.categories.filter((x: any) => x.type === 'EXPENSE' && !x.parent_id).map((x: any) => { const budget: any = byCategory.get(x.id); const used: any = spent.get(x.id) || 0; return { ...x, budget, budgetText: budget ? money(budget.amount_cents) : '未设置', spentText: money(used), progress: budget ? Math.min(Math.round(used / budget.amount_cents * 100), 100) : 0 } })
      this.setData({ total: total ? { ...total, amountText: money(total.amount_cents), remainingText: money(total.amount_cents - report.totals.expense_cents), progress: Math.min(Math.round(report.totals.expense_cents / total.amount_cents * 100), 100) } : null, categories })
    } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  monthEnd() { const [year, month] = this.data.month.split('-').map(Number); return `${this.data.month}-${String(new Date(year, month, 0).getDate()).padStart(2,'0')}` },
  monthChange(event: WechatMiniprogram.PickerChange) { this.setData({ month: String(event.detail.value) }, () => this.load()) },
  editTotal() { this.editBudget('TOTAL', null, this.data.total?.amount_cents) },
  editCategory(event: WechatMiniprogram.TouchEvent) { const category = this.data.categories.find((x: any) => x.id === event.currentTarget.dataset.id); this.editBudget('CATEGORY', category.id, category.budget?.amount_cents) },
  editBudget(scope: string, categoryId: string | null, current?: number) {
    wx.showModal({ title: scope === 'TOTAL' ? '设置总预算' : '设置分类预算', editable: true, placeholderText: current ? money(current) : '请输入金额（元）', success: async result => {
      if (!result.confirm) return
      const amount = Math.round(Number(result.content) * 100)
      if (!Number.isInteger(amount) || amount <= 0) return wx.showToast({ title: '预算必须大于 0', icon: 'none' })
      try { await request('/api/budgets', 'PUT', { month: this.data.month, scope, category_id: categoryId, amount_cents: amount, is_active: true }); this.load() }
      catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
    } })
  },
  back() { wx.navigateBack() },
})
