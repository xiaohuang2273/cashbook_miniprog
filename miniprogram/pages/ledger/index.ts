import { request } from '../../services/api'
import { iconPath, isoToday, money, monthRange } from '../../utils/format'
import { getNavMetrics } from '../../utils/layout'

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function formatTime(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

Page({
  data: { pageTop: getNavMetrics().tabPageTop, month: isoToday().slice(0, 7), type: '', search: '', groups: [] as any[], totals: { expense: '0.00', income: '0.00', balance: '0.00' }, loading: true },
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
        request<any>(`/api/transactions?${query.join('&')}`),
        request<any>(`/api/reports?start=${range.start}&end=${range.end}&mode=attribution`),
        request<any>('/api/bootstrap'),
      ])
      const categories = new Map(bootstrap.categories.map((item: any) => [item.id, item]))
      const map = new Map<string, any[]>()
      result.items.forEach((item: any) => {
        const list = map.get(item.occurred_on) || []
        const category: any = categories.get(item.category_id) || {}
        const sub: any = item.subcategory_id ? categories.get(item.subcategory_id) : null
        list.push({
          ...item,
          category: category.name,
          desc: item.note || sub?.name || '',
          timeText: formatTime(item.created_at),
          icon: iconPath(category.icon),
          iconBg: `${category.color || '#FFD84D'}2E`,
          amount: money(item.net_amount_cents),
          original: money(item.amount_cents),
          sign: item.type === 'INCOME' ? '+' : '−',
          refundText: item.refund_status === 'FULL' ? `已全退 ￥${money(item.refunded_cents)}` : item.refund_status === 'PARTIAL' ? `退款 +￥${money(item.refunded_cents)}` : '',
        })
        map.set(item.occurred_on, list)
      })
      const groups = [...map].map(([date, items]) => {
        const expenseCents = items.reduce((s, x) => s + (x.type === 'EXPENSE' ? x.net_amount_cents : 0), 0)
        const incomeCents = items.reduce((s, x) => s + (x.type === 'INCOME' ? x.amount_cents : 0), 0)
        const parts: string[] = []
        if (incomeCents > 0) parts.push(`收入 ￥${money(incomeCents)}`)
        if (expenseCents > 0 || !parts.length) parts.push(`支出 ￥${money(expenseCents)}`)
        return { date, label: this.dateLabel(date), items, summaryText: parts.join('　') }
      })
      this.setData({ groups, totals: { expense: money(report.totals.expense_cents), income: money(report.totals.income_cents), balance: money(report.totals.balance_cents) }, loading: false })
    } catch (error) { this.setData({ loading: false }); wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  dateLabel(value: string) {
    const today = isoToday()
    const [year, month, day] = value.split('-').map(Number)
    const md = `${month}月${day}日`
    if (value === today) return `${md} 今天`
    const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()]
    return `${md} ${weekday}`
  },
  monthChange(event: WechatMiniprogram.PickerChange) { this.setData({ month: String(event.detail.value) }, () => this.load()) },
  switchType(event: WechatMiniprogram.TouchEvent) { this.setData({ type: event.currentTarget.dataset.type }, () => this.load()) },
  searchInput(event: WechatMiniprogram.Input) { this.setData({ search: event.detail.value }) },
  search() { this.load() },
  open(event: WechatMiniprogram.TouchEvent) { wx.navigateTo({ url: `/pages/detail/index?id=${event.currentTarget.dataset.id}` }) },
  add() { wx.navigateTo({ url: '/pages/entry/index' }) },
})
