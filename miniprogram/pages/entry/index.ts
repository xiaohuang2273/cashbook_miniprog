import { request } from '../../services/api'
import { iconPath, isoToday, money, uuid } from '../../utils/format'

Page({
  data: {
    id: '', editing: false, type: 'EXPENSE', amount: '0', categoryId: '', subcategoryId: '',
    occurredOn: isoToday(), today: isoToday(), note: '', paymentId: '', paymentIndex: 0,
    categories: [] as any[], allCategories: [] as any[], allTemplates: [] as any[], subcategories: [] as any[], payments: [] as any[], tags: [] as any[], selectedTags: [] as string[],
    keys: ['1','2','3','⌫','4','5','6','清空','7','8','9','保存','.','0','00','保存'], saving: false,
  },
  async onLoad(query: Record<string, string>) {
    this.setData({ id: query.id || '', editing: Boolean(query.id) })
    try {
      const bootstrap = await request<any>('/api/bootstrap')
      const roots = bootstrap.categories.filter((item: any) => !item.parent_id).map((item: any) => ({ ...item, iconPath: iconPath(item.icon) }))
      this.setData({ allCategories: bootstrap.categories, allTemplates: bootstrap.templates, payments: bootstrap.payment_methods, tags: bootstrap.tags.map((tag: any) => ({ ...tag, selected: false })) })
      if (query.id) await this.loadTransaction(query.id, roots)
      else if (query.template) this.applyTemplate(bootstrap.templates.find((item: any) => item.id === query.template), roots)
      else this.applyType('EXPENSE', roots)
    } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  async loadTransaction(id: string, roots: any[]) {
    const item = await request<any>(`/api/transactions/${id}`)
    const amount = money(item.amount_cents).replace(/,/g, '')
    const selected = item.tags.map((tag: any) => tag.id)
    this.applyType(item.type, roots, item.category_id)
    this.setData({ amount, categoryId: item.category_id, subcategoryId: item.subcategory_id || '', occurredOn: item.occurred_on, note: item.note, paymentId: item.payment_method_id || '', selectedTags: selected, tags: this.data.tags.map((tag: any) => ({ ...tag, selected: selected.includes(tag.id) })) })
    this.syncPaymentIndex(item.payment_method_id)
    this.syncSubs(item.category_id)
  },
  applyTemplate(template: any, roots: any[]) {
    if (!template) return this.applyType('EXPENSE', roots)
    this.applyType(template.type, roots, template.category_id)
    const selected = template.tag_ids || []
    this.setData({ amount: template.amount_cents ? money(template.amount_cents).replace(/,/g, '') : '0', categoryId: template.category_id, subcategoryId: template.subcategory_id || '', note: template.note || '', paymentId: template.payment_method_id || '', selectedTags: selected, tags: this.data.tags.map((tag: any) => ({ ...tag, selected: selected.includes(tag.id) })) })
    this.syncPaymentIndex(template.payment_method_id); this.syncSubs(template.category_id)
  },
  applyType(type: string, rootItems?: any[], selected = '') {
    const roots = rootItems || this.data.allCategories
    const categories = roots.filter((item: any) => item.type === type).map((item: any) => ({ ...item, selected: item.id === selected }))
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
    if (key === '保存') return this.save()
    if (key === '清空') return this.setData({ amount: '0' })
    if (key === '⌫') return this.setData({ amount: this.data.amount.length > 1 ? this.data.amount.slice(0, -1) : '0' })
    let amount = this.data.amount
    if (key === '.' && amount.includes('.')) return
    if (amount.includes('.') && amount.split('.')[1].length >= 2) return
    if (key === '00' && amount === '0') return
    amount = amount === '0' && key !== '.' ? key : amount + key
    if (Number(amount) > 99999999.99) return
    this.setData({ amount })
  },
  dateChange(event: WechatMiniprogram.PickerChange) { this.setData({ occurredOn: String(event.detail.value) }) },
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
