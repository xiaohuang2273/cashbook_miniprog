import { request } from '../../services/api'
import { iconPath, money } from '../../utils/format'

Page({
  data: { templates: [] as any[], allCategories: [] as any[], categories: [] as any[], payments: [] as any[], type: 'EXPENSE', editingId: '', name: '', amount: '', categoryIndex: 0, paymentIndex: 0, note: '' },
  onShow() { this.load() },
  async load() {
    try {
      const bootstrap = await request<any>('/api/bootstrap')
      const allCategories = bootstrap.categories.filter((x: any) => !x.parent_id && x.is_active)
      const roots = allCategories.filter((x: any) => x.type === this.data.type)
      const map = new Map<string, any>(bootstrap.categories.map((x: any) => [x.id, x]))
      this.setData({ allCategories, categories: roots, payments: bootstrap.payment_methods.filter((x: any) => x.is_active), templates: bootstrap.templates.map((x: any) => ({ ...x, amountText: x.amount_cents ? money(x.amount_cents) : '录入时填写', categoryName: map.get(x.category_id)?.name, icon: iconPath(map.get(x.category_id)?.icon), typeText: x.type === 'EXPENSE' ? '支出' : '收入' })) })
    } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  input(event: WechatMiniprogram.Input) { this.setData({ [event.currentTarget.dataset.field]: event.detail.value }) },
  categoryChange(event: WechatMiniprogram.PickerChange) { this.setData({ categoryIndex: Number(event.detail.value) }) },
  paymentChange(event: WechatMiniprogram.PickerChange) { this.setData({ paymentIndex: Number(event.detail.value) }) },
  switchType(event: WechatMiniprogram.TouchEvent) { const type = event.currentTarget.dataset.type; this.setData({ type, categories: this.data.allCategories.filter((x: any) => x.type === type), categoryIndex: 0 }) },
  edit(event: WechatMiniprogram.TouchEvent) {
    const item = this.data.templates.find((x: any) => x.id === event.currentTarget.dataset.id)
    const categories = this.data.allCategories.filter((x: any) => x.type === item.type)
    this.setData({ editingId: item.id, type: item.type, categories, name: item.name, amount: item.amount_cents ? String(item.amount_cents / 100) : '', categoryIndex: Math.max(categories.findIndex((x: any) => x.id === item.category_id),0), paymentIndex: Math.max(this.data.payments.findIndex((x: any) => x.id === item.payment_method_id),0), note: item.note || '' })
  },
  reset() { const type = 'EXPENSE'; this.setData({ editingId: '', type, categories: this.data.allCategories.filter((x: any) => x.type === type), name: '', amount: '', categoryIndex: 0, paymentIndex: 0, note: '' }) },
  async save() {
    if (!this.data.name.trim() || !this.data.categories.length) return wx.showToast({ title: '请填写模板名称', icon: 'none' })
    const cents = this.data.amount ? Math.round(Number(this.data.amount) * 100) : null
    if (this.data.amount && (!cents || cents <= 0)) return wx.showToast({ title: '金额格式不正确', icon: 'none' })
    const category = this.data.categories[this.data.categoryIndex]
    const payload = { name: this.data.name.trim(), type: this.data.type, amount_cents: cents, category_id: category.id, subcategory_id: null, payment_method_id: this.data.payments[this.data.paymentIndex]?.id || null, note: this.data.note.trim(), tag_ids: [], sort_order: this.data.templates.length, is_active: true }
    try { await request(`/api/templates${this.data.editingId ? '/'+this.data.editingId : ''}`, this.data.editingId ? 'PUT' : 'POST', payload); wx.showToast({ title: '模板已保存', icon: 'success' }); this.reset(); this.load() }
    catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  remove(event: WechatMiniprogram.TouchEvent) { const id = event.currentTarget.dataset.id; wx.showModal({ title: '停用这个模板？', success: async result => { if (result.confirm) { await request(`/api/templates/${id}`, 'DELETE'); this.load() } } }) },
  use(event: WechatMiniprogram.TouchEvent) { wx.navigateTo({ url: `/pages/entry/index?template=${event.currentTarget.dataset.id}` }) },
  back() { wx.navigateBack() },
})
