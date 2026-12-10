import { request } from '../../services/api'
import { iconPath, isoToday, money, uuid } from '../../utils/format'
import { getNavMetrics } from '../../utils/layout'

const nav = getNavMetrics()
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function shiftIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

function formatDateLabel(iso: string, today: string): string {
  if (!iso) return ''
  if (iso === today) return `${iso}（今天）`
  if (iso === shiftIso(today, -1)) return `${iso}（昨天）`
  const [y, m, d] = iso.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()]
  return `${iso}（${weekday}）`
}

function buildCalendar(year: number, month: number, selected: string, today: string) {
  const firstDow = new Date(year, month - 1, 1).getDay()
  const leading = (firstDow + 6) % 7 // Monday first
  const daysInMonth = new Date(year, month, 0).getDate()
  const cells: Array<{ key: string; day: number; iso: string; empty: boolean; disabled: boolean; selected: boolean; isToday: boolean }> = []
  for (let i = 0; i < leading; i++) {
    cells.push({ key: `e-${i}`, day: 0, iso: '', empty: true, disabled: true, selected: false, isToday: false })
  }
  const ym = `${year}-${String(month).padStart(2, '0')}`
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${ym}-${String(day).padStart(2, '0')}`
    cells.push({
      key: iso,
      day,
      iso,
      empty: false,
      disabled: iso > today,
      selected: iso === selected,
      isToday: iso === today,
    })
  }
  const [ty, tm] = today.split('-').map(Number)
  const canNextMonth = year < ty || (year === ty && month < tm)
  return {
    calYear: year,
    calMonth: month,
    calTitle: `${year}年${month}月`,
    calDays: cells,
    canNextMonth,
  }
}

const initialToday = isoToday()

Page({
  data: {
    headerTop: nav.headerTop, headerHeight: nav.headerHeight,
    id: '', editing: false, type: 'EXPENSE', amount: '0', categoryId: '', subcategoryId: '',
    occurredOn: initialToday, dateLabel: formatDateLabel(initialToday, initialToday), today: initialToday,
    calendarOpen: false, calYear: Number(initialToday.slice(0, 4)), calMonth: Number(initialToday.slice(5, 7)),
    calTitle: '', calDays: [] as any[], canNextMonth: false,
    note: '', paymentId: '', paymentIndex: 0,
    categories: [] as any[], allCategories: [] as any[], subcategories: [] as any[], payments: [] as any[], tags: [] as any[], selectedTags: [] as string[],
    saving: false, loading: true, loadError: '',
  },
  async onLoad(query: Record<string, string>) {
    this.setData({ id: query.id || '', editing: Boolean(query.id) })
    await this.loadBootstrap()
  },
  async loadBootstrap() {
    this.setData({ loading: true, loadError: '' })
    try {
      const bootstrap = await request<any>('/api/bootstrap')
      const allCategories = bootstrap.categories.filter((item: any) => item.is_active).map((item: any) => ({ ...item, iconPath: iconPath(item.icon) }))
      const roots = allCategories.filter((item: any) => !item.parent_id)
      const payments = bootstrap.payment_methods.filter((item: any) => item.is_active)
      this.setData({ allCategories, payments, paymentId: payments[0]?.id || '', paymentIndex: 0, tags: bootstrap.tags.filter((tag: any) => tag.is_active).map((tag: any) => ({ ...tag, selected: false })) })
      if (this.data.id) await this.loadTransaction(this.data.id, roots)
      else this.applyType('EXPENSE', roots)
      this.setData({ loading: false })
    } catch (error) {
      const message = (error as Error).message
      this.setData({ loading: false, loadError: message })
      wx.showToast({ title: message, icon: 'none', duration: 3000 })
    }
  },
  async loadTransaction(id: string, roots: any[]) {
    const item = await request<any>(`/api/transactions/${id}`)
    const amount = money(item.amount_cents).replace(/,/g, '')
    const selected = item.tags.map((tag: any) => tag.id)
    this.applyType(item.type, roots, item.category_id)
    this.setData({
      amount,
      categoryId: item.category_id,
      subcategoryId: item.subcategory_id || '',
      occurredOn: item.occurred_on,
      dateLabel: formatDateLabel(item.occurred_on, this.data.today),
      note: item.note,
      paymentId: item.payment_method_id || '',
      selectedTags: selected,
      tags: this.data.tags.map((tag: any) => ({ ...tag, selected: selected.includes(tag.id) })),
    })
    this.syncPaymentIndex(item.payment_method_id)
    this.syncSubs(item.category_id)
  },
  applyType(type: string, rootItems?: any[], selected = '') {
    const roots = rootItems || this.data.allCategories
    const categories = roots.filter((item: any) => !item.parent_id && item.type === type).map((item: any) => ({ ...item, iconPath: item.iconPath || iconPath(item.icon), selected: item.id === selected }))
    this.setData({ type, categories, categoryId: selected, subcategoryId: '', subcategories: [] })
  },
  switchType(event: WechatMiniprogram.TouchEvent) { this.applyType(event.currentTarget.dataset.type) },
  chooseCategory(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id as string
    this.setData({ categoryId: id, categories: this.data.categories.map((item: any) => ({ ...item, selected: item.id === id })), subcategoryId: '' })
    this.syncSubs(id)
  },
  syncSubs(id: string) {
    const all = (this.data.allCategories || []) as any[]
    this.setData({ subcategories: all.filter(item => item.parent_id === id).map(item => ({ ...item, selected: item.id === this.data.subcategoryId })) })
  },
  chooseSub(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id as string
    this.setData({ subcategoryId: id, subcategories: this.data.subcategories.map((item: any) => ({ ...item, selected: item.id === id })) })
  },
  key(event: WechatMiniprogram.TouchEvent) {
    const key = event.currentTarget.dataset.key as string
    if (key === '⌫') return this.setData({ amount: this.data.amount.length > 1 ? this.data.amount.slice(0, -1) : '0' })
    let amount = this.data.amount
    if (key === '.' && amount.includes('.')) return
    if (amount.includes('.') && amount.split('.')[1].length >= 2) return
    amount = amount === '0' && key !== '.' ? key : amount + key
    if (Number(amount) > 99999999.99) return
    this.setData({ amount })
  },
  openCalendar() {
    const today = isoToday()
    const anchor = this.data.occurredOn || today
    const [year, month] = anchor.split('-').map(Number)
    this.setData({
      today,
      calendarOpen: true,
      ...buildCalendar(year, month, anchor, today),
    })
  },
  closeCalendar() { this.setData({ calendarOpen: false }) },
  noop() {},
  prevCalMonth() {
    let year = this.data.calYear
    let month = this.data.calMonth - 1
    if (month < 1) { year -= 1; month = 12 }
    this.setData(buildCalendar(year, month, this.data.occurredOn, this.data.today))
  },
  nextCalMonth() {
    if (!this.data.canNextMonth) return
    let year = this.data.calYear
    let month = this.data.calMonth + 1
    if (month > 12) { year += 1; month = 1 }
    this.setData(buildCalendar(year, month, this.data.occurredOn, this.data.today))
  },
  pickCalDay(event: WechatMiniprogram.TouchEvent) {
    const iso = String(event.currentTarget.dataset.iso || '')
    const disabled = Boolean(event.currentTarget.dataset.disabled)
    if (!iso || disabled) return
    this.setData({
      occurredOn: iso,
      dateLabel: formatDateLabel(iso, this.data.today),
      calendarOpen: false,
    })
  },
  pickQuickDay(event: WechatMiniprogram.TouchEvent) {
    const offset = Number(event.currentTarget.dataset.offset || 0)
    const today = isoToday()
    const iso = shiftIso(today, offset)
    this.setData({
      today,
      occurredOn: iso,
      dateLabel: formatDateLabel(iso, today),
      calendarOpen: false,
    })
  },
  noteInput(event: WechatMiniprogram.Input) { this.setData({ note: event.detail.value }) },
  paymentChange(event: WechatMiniprogram.PickerChange) {
    const index = Number(event.detail.value); this.setData({ paymentIndex: index, paymentId: this.data.payments[index]?.id || '' })
  },
  syncPaymentIndex(id: string) { const index = this.data.payments.findIndex((item: any) => item.id === id); this.setData({ paymentIndex: Math.max(index, 0) }) },
  toggleTag(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id as string
    const selected = this.data.selectedTags.includes(id) ? this.data.selectedTags.filter(item => item !== id) : [...this.data.selectedTags, id]
    this.setData({ selectedTags: selected, tags: this.data.tags.map((tag: any) => ({ ...tag, selected: selected.includes(tag.id) })) })
  },
  retry() { this.loadBootstrap() },
  async save() {
    if (this.data.saving) return
    const cents = Math.round(Number(this.data.amount) * 100)
    if (!Number.isInteger(cents) || cents <= 0) return wx.showToast({ title: '请输入有效金额', icon: 'none' })
    if (!this.data.categoryId) return wx.showToast({ title: '请选择一级分类', icon: 'none' })
    this.setData({ saving: true })
    const payload: any = { type: this.data.type, amount_cents: cents, category_id: this.data.categoryId, subcategory_id: this.data.subcategoryId || null, occurred_on: this.data.occurredOn, payment_method_id: this.data.paymentId || null, note: this.data.note.trim(), tag_ids: this.data.selectedTags }
    try {
      if (this.data.editing) await request(`/api/transactions/${this.data.id}`, 'PUT', payload)
      else await request('/api/transactions', 'POST', { ...payload, request_id: uuid() })
      wx.showToast({ title: this.data.editing ? '已更新' : '已保存', icon: 'success' })
      setTimeout(() => wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/home/index' }) }), 500)
    } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none', duration: 3000 }) }
    finally { this.setData({ saving: false }) }
  },
  back() { wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/home/index' }) }) },
})
