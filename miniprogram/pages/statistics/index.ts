import { request } from '../../services/api'
import { isoToday, money, monthRange } from '../../utils/format'
import { getNavMetrics } from '../../utils/layout'

const WEEK_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const localIso = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`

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

function shiftAnchor(period: string, anchor: string, delta: number): string {
  const current = new Date(`${anchor}T00:00:00`)
  if (period === 'week') {
    current.setDate(current.getDate() + delta * 7)
    return localIso(current)
  }
  if (period === 'year') {
    return `${current.getFullYear() + delta}-01-01`
  }
  const next = new Date(current.getFullYear(), current.getMonth() + delta, 1)
  return localIso(next)
}

function prettyRange(start: string, end: string): string {
  const [sy, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  if (sy === ey) return `${sm}月${sd}日 — ${em}月${ed}日`
  return `${sy}年${sm}月${sd}日 — ${ey}年${em}月${ed}日`
}

function niceTicks(maxCents: number): { ceilCents: number; ticks: string[] } {
  const maxYuan = Math.max(maxCents / 100, 1)
  const stepBase = Math.pow(10, Math.floor(Math.log10(maxYuan / 4 || 1)))
  const rawStep = maxYuan / 4 / stepBase
  const niceFactor = rawStep <= 1 ? 1 : rawStep <= 2 ? 2 : rawStep <= 5 ? 5 : 10
  const step = Math.max(niceFactor * stepBase, 1)
  const ceilYuan = step * 4
  return {
    ceilCents: Math.round(ceilYuan * 100),
    ticks: [4, 3, 2, 1, 0].map(i => {
      const val = Math.round(step * i)
      return val >= 10000 ? `${(val / 10000).toFixed(1)}w` : String(val)
    }),
  }
}

Page({
  data: {
    pageTop: getNavMetrics().tabPageTop,
    period: 'week', mode: 'attribution', anchor: isoToday(), customStart: isoToday(), customEnd: isoToday(), rangeLabel: '',
    totals: { income: '0.00', expense: '0.00', balance: '0.00', refund: '0.00' },
    categories: [] as any[], trend: [] as any[], yTicks: ['400', '300', '200', '100', '0'],
    trendTitle: '每日支出趋势', summary: [] as string[], loading: true,
  },
  onShow() { this.load() },
  selectPeriod(event: WechatMiniprogram.TouchEvent) { this.setData({ period: event.currentTarget.dataset.period }, () => this.load()) },
  selectMode(event: WechatMiniprogram.TouchEvent) { this.setData({ mode: event.currentTarget.dataset.mode }, () => this.load()) },
  prevPeriod() { this.setData({ anchor: shiftAnchor(this.data.period, this.data.anchor, -1) }, () => this.load()) },
  nextPeriod() { this.setData({ anchor: shiftAnchor(this.data.period, this.data.anchor, 1) }, () => this.load()) },
  anchorChange(event: WechatMiniprogram.PickerChange) { this.setData({ anchor: String(event.detail.value) }, () => this.load()) },
  customChange(event: WechatMiniprogram.PickerChange) { this.setData({ [event.currentTarget.dataset.field]: String(event.detail.value) }) },
  customLoad() { this.load() },
  async load() {
    this.setData({ loading: true })
    const range = this.data.period === 'custom' ? { start: this.data.customStart, end: this.data.customEnd } : rangeFor(this.data.period, this.data.anchor)
    try {
      const result = await request<any>(`/api/reports?start=${range.start}&end=${range.end}&mode=${this.data.mode}`)
      const maxRaw = Math.max(...result.trend.map((item: any) => Math.max(item.expense_cents, item.refund_cents, 0)), 100)
      const { ceilCents, ticks } = niceTicks(maxRaw)
      const categories = result.categories.map((item: any) => ({ ...item, amount: money(item.amount_cents), percent: (item.ratio * 100).toFixed(1), width: Math.max(item.ratio * 100, 2) }))
      const isWeek = this.data.period === 'week' && result.trend.length === 7
      const trend = result.trend.map((item: any, idx: number) => ({
        ...item,
        label: isWeek ? WEEK_LABELS[idx] : (result.trend_granularity === 'month' ? `${Number(item.date.slice(5))}月` : item.date.slice(5).replace('-', '/')),
        amount: money(item.expense_cents),
        refund: money(item.refund_cents),
        height: item.expense_cents > 0 ? Math.max(Math.round((item.expense_cents / ceilCents) * 180), 8) : 4,
        refundHeight: item.refund_cents > 0 ? Math.max(Math.round((item.refund_cents / ceilCents) * 180), 8) : 0,
      }))
      this.setData({
        loading: false,
        rangeLabel: prettyRange(range.start, range.end),
        trendTitle: result.trend_granularity === 'month' ? '每月支出趋势' : '每日支出趋势',
        yTicks: ticks,
        totals: { income: money(result.totals.income_cents), expense: money(result.totals.expense_cents), balance: money(result.totals.balance_cents), refund: money(result.totals.refund_cents) },
        categories,
        trend,
        summary: result.summary,
      }, () => this.drawRing(categories))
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
      const lineWidth = Math.min(target.width, target.height) * .25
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
