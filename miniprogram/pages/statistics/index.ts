import { request } from '../../services/api'
import { isoToday, money, monthRange } from '../../utils/format'

const localIso = (value: Date) => `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`

function rangeFor(period: string, anchor: string) {
  const current = new Date(`${anchor}T00:00:00`)
  if (period === 'week') {
    const day = current.getDay() || 7
    const start = new Date(current); start.setDate(current.getDate() - day + 1)
    const end = new Date(start); end.setDate(start.getDate() + 6)
    return { start: localIso(start), end: localIso(end) }
  }
  if (period === 'year') return { start: `${current.getFullYear()}-01-01`, end: `${current.getFullYear()}-12-31` }
  return monthRange(anchor)
}

Page({
  data: {
    period: 'week', mode: 'attribution', anchor: isoToday(), customStart: isoToday(), customEnd: isoToday(), rangeLabel: '',
    totals: { income: '0.00', expense: '0.00', balance: '0.00', refund: '0.00' }, categories: [] as any[], trend: [] as any[], summary: [] as string[], loading: true,
  },
  onShow() { this.load() },
  selectPeriod(event: WechatMiniprogram.TouchEvent) { this.setData({ period: event.currentTarget.dataset.period }, () => this.load()) },
  selectMode(event: WechatMiniprogram.TouchEvent) { this.setData({ mode: event.currentTarget.dataset.mode }, () => this.load()) },
  anchorChange(event: WechatMiniprogram.PickerChange) { this.setData({ anchor: String(event.detail.value) }, () => this.load()) },
  customChange(event: WechatMiniprogram.PickerChange) { this.setData({ [event.currentTarget.dataset.field]: String(event.detail.value) }) },
  customLoad() { this.load() },
  async load() {
    this.setData({ loading: true })
    const range = this.data.period === 'custom' ? { start: this.data.customStart, end: this.data.customEnd } : rangeFor(this.data.period, this.data.anchor)
    try {
      const result = await request<any>(`/api/reports?start=${range.start}&end=${range.end}&mode=${this.data.mode}`)
      const max = Math.max(...result.trend.map((item: any) => Math.max(item.expense_cents, item.refund_cents, 0)), 1)
      const categories = result.categories.map((item: any) => ({ ...item, amount: money(item.amount_cents), percent: (item.ratio * 100).toFixed(1), width: Math.max(item.ratio * 100, 2) }))
      const trend = result.trend.map((item: any) => ({ ...item, label: item.date.slice(5).replace('-', '/'), amount: money(item.expense_cents), refund: money(item.refund_cents), height: Math.max(Math.round(Math.max(item.expense_cents, 0) / max * 140), 4), refundHeight: item.refund_cents ? Math.max(Math.round(item.refund_cents / max * 140), 4) : 0 }))
      this.setData({ loading: false, rangeLabel: `${range.start} — ${range.end}`, totals: { income: money(result.totals.income_cents), expense: money(result.totals.expense_cents), balance: money(result.totals.balance_cents), refund: money(result.totals.refund_cents) }, categories, trend, summary: result.summary }, () => this.drawRing(categories))
    } catch (error) { this.setData({ loading: false }); wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  drawRing(categories: any[]) {
    wx.createSelectorQuery().in(this).select('#ring').fields({ node: true, size: true }).exec((result: any[]) => {
      const target = result[0]
      if (!target?.node || !target.width || !target.height) return
      const canvas = target.node
      const ratio = wx.getWindowInfo().pixelRatio
      canvas.width = Math.round(target.width * ratio)
      canvas.height = Math.round(target.height * ratio)
      const ctx = canvas.getContext('2d')
      ctx.scale(ratio, ratio)
      const centerX = target.width / 2
      const centerY = target.height / 2
      const lineWidth = Math.min(target.width, target.height) * .22
      const radius = (Math.min(target.width, target.height) - lineWidth) / 2 - 2
      let angle = -Math.PI / 2
      categories.forEach(item => {
        const next = angle + item.ratio * Math.PI * 2
        ctx.strokeStyle = item.color
        ctx.lineWidth = lineWidth
        ctx.lineCap = 'butt'
        ctx.beginPath()
        ctx.arc(centerX, centerY, radius, angle, next)
        ctx.stroke()
        angle = next
      })
    })
  },
})
