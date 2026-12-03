import { request } from '../../services/api'
import { iconPath, isoToday, money, monthRange } from '../../utils/format'

Page({
  data: { month: isoToday().slice(0, 7), type: '', search: '', groups: [] as any[], totals: { expense: '0.00', income: '0.00', balance: '0.00' }, loading: true },
  onShow() { this.load() },
  onPullDownRefresh() { this.load().finally(() => wx.stopPullDownRefresh()) },
  async load() {
    this.setData({ loading: true })
    const range = monthRange(`${this.data.month}-01`)
    const query = [`start=${range.start}`, `end=${range.end}`, 'sort=date_desc']
    if (this.data.type) query.push(`type=${this.data.type}`)
    if (this.data.search) query.push(`search=${encodeURIComponent(this.data.search)}`)
    try {
      const [result, report, bootstrap] = await Promise.all([
        request<any>(`/api/transactions?${query.join('&')}`), request<any>(`/api/reports?start=${range.start}&end=${range.end}&mode=attribution`), request<any>('/api/bootstrap'),
      ])
      const categories = new Map(bootstrap.categories.map((item: any) => [item.id, item]))
      const map = new Map<string, any[]>()
      result.items.forEach((item: any) => {
        const list = map.get(item.occurred_on) || []
        const category: any = categories.get(item.category_id) || {}
        list.push({ ...item, category: category.name, icon: iconPath(category.icon), amount: money(item.net_amount_cents), original: money(item.amount_cents), sign: item.type === 'INCOME' ? '+' : '−', refundText: item.refund_status === 'FULL' ? '全额退款' : item.refund_status === 'PARTIAL' ? `已退￥${money(item.refunded_cents)}` : '' })
        map.set(item.occurred_on, list)
      })
      const groups = [...map].map(([date, items]) => ({ date, label: this.dateLabel(date), items, expense: money(items.reduce((s, x) => s + (x.type === 'EXPENSE' ? x.net_amount_cents : 0), 0)), income: money(items.reduce((s, x) => s + (x.type === 'INCOME' ? x.amount_cents : 0), 0)) }))
      this.setData({ groups, totals: { expense: money(report.totals.expense_cents), income: money(report.totals.income_cents), balance: money(report.totals.balance_cents) }, loading: false })
    } catch (error) { this.setData({ loading: false }); wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  dateLabel(value: string) { const today = isoToday(); if (value === today) return `${value.slice(5).replace('-', '月')}日 今天`; return `${value.slice(5).replace('-', '月')}日` },
  monthChange(event: WechatMiniprogram.PickerChange) { this.setData({ month: String(event.detail.value) }, () => this.load()) },
  switchType(event: WechatMiniprogram.TouchEvent) { this.setData({ type: event.currentTarget.dataset.type }, () => this.load()) },
  searchInput(event: WechatMiniprogram.Input) { this.setData({ search: event.detail.value }) },
  search() { this.load() },
  open(event: WechatMiniprogram.TouchEvent) { wx.navigateTo({ url: `/pages/detail/index?id=${event.currentTarget.dataset.id}` }) },
  add() { wx.navigateTo({ url: '/pages/entry/index' }) },
})
