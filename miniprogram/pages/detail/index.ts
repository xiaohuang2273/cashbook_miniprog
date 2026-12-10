import { request } from '../../services/api'
import { money, isoToday, uuid } from '../../utils/format'
import { getNavMetrics } from '../../utils/layout'

const nav = getNavMetrics()

Page({
  data: {
    headerTop: nav.headerTop,
    headerHeight: nav.headerHeight,
    id: '',
    item: null as any,
    category: '',
    categoryText: '',
    tagsText: '',
    subcategory: '',
    payment: '',
    amount: '0.00',
    net: '0.00',
    refunded: '0.00',
    deleted: false,
    today: isoToday(),
    refundModalOpen: false,
    editingRefundId: '',
    refundModalTitle: '记录退款',
    refundMaxText: '0.00',
    refundAmount: '',
    refundDate: isoToday(),
    refundSaving: false,
  },
  onLoad(query: Record<string, string>) { this.setData({ id: query.id }); this.load() },
  onShow() { if (this.data.id) this.load() },
  async load() {
    try {
      const [item, bootstrap] = await Promise.all([request<any>(`/api/transactions/${this.data.id}?include_deleted=true`), request<any>('/api/bootstrap')])
      const categories = new Map<string, string>(bootstrap.categories.map((x: any) => [x.id, x.name]))
      const payments = new Map<string, string>(bootstrap.payment_methods.map((x: any) => [x.id, x.name]))
      const category = categories.get(item.category_id) || ''
      const subcategory = categories.get(item.subcategory_id) || ''
      item.refunds = item.refunds.map((refund: any) => ({ ...refund, amountText: money(refund.amount_cents) }))
      this.setData({
        item,
        category,
        subcategory,
        categoryText: subcategory ? `${category} · ${subcategory}` : category,
        tagsText: item.tags.length ? item.tags.map((tag: any) => tag.name).join('、') : '无',
        payment: payments.get(item.payment_method_id) || '未指定',
        amount: money(item.amount_cents),
        net: money(item.net_amount_cents),
        refunded: money(item.refunded_cents),
        deleted: Boolean(item.deleted_at),
        today: isoToday(),
      })
    } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  edit() { wx.navigateTo({ url: `/pages/entry/index?id=${this.data.id}` }) },
  refund() {
    const remaining = this.data.item.amount_cents - this.data.item.refunded_cents
    if (remaining <= 0) return wx.showToast({ title: '已全部退款', icon: 'none' })
    const today = isoToday()
    this.setData({
      today,
      refundModalOpen: true,
      editingRefundId: '',
      refundModalTitle: '记录退款',
      refundMaxText: money(remaining),
      refundAmount: money(remaining).replace(/,/g, ''),
      refundDate: today,
    })
  },
  refundAction(event: WechatMiniprogram.TouchEvent) {
    const refund = this.data.item.refunds.find((x: any) => x.id === event.currentTarget.dataset.id)
    if (refund.deleted_at) return wx.showModal({ title: '恢复这笔退款？', content: `￥${money(refund.amount_cents)} · ${refund.refunded_on}`, success: async result => {
      if (result.confirm) try { await request(`/api/refunds/${refund.id}/restore`, 'POST'); this.load() } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
    } })
    wx.showActionSheet({ itemList: ['修改退款', '撤销退款'], success: result => {
      if (result.tapIndex === 0) this.editRefund(refund)
      if (result.tapIndex === 1) wx.showModal({ title: '撤销这笔退款？', content: '撤销后可在此处恢复。', success: async confirm => { if (confirm.confirm) try { await request(`/api/refunds/${refund.id}`, 'DELETE'); this.load() } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) } } })
    } })
  },
  editRefund(refund: any) {
    const maxAllowed = this.data.item.amount_cents - this.data.item.refunded_cents + refund.amount_cents
    this.setData({
      today: isoToday(),
      refundModalOpen: true,
      editingRefundId: refund.id,
      refundModalTitle: '修改退款',
      refundMaxText: money(maxAllowed),
      refundAmount: money(refund.amount_cents).replace(/,/g, ''),
      refundDate: refund.refunded_on,
    })
  },
  refundAmountInput(event: WechatMiniprogram.Input) { this.setData({ refundAmount: event.detail.value }) },
  refundDateChange(event: WechatMiniprogram.PickerChange) { this.setData({ refundDate: String(event.detail.value) }) },
  closeRefundModal() { if (!this.data.refundSaving) this.setData({ refundModalOpen: false }) },
  noop() {},
  async submitRefund() {
    if (this.data.refundSaving) return
    const cents = Math.round(Number(this.data.refundAmount) * 100)
    if (!Number.isInteger(cents) || cents <= 0) return wx.showToast({ title: '请输入大于 0 的退款金额', icon: 'none' })
    if (!this.data.refundDate) return wx.showToast({ title: '请选择退款到账日期', icon: 'none' })
    this.setData({ refundSaving: true })
    try {
      if (this.data.editingRefundId) {
        await request(`/api/refunds/${this.data.editingRefundId}`, 'PUT', {
          amount_cents: cents,
          refunded_on: this.data.refundDate,
        })
        wx.showToast({ title: '退款已更新', icon: 'success' })
      } else {
        await request(`/api/transactions/${this.data.id}/refunds`, 'POST', {
          amount_cents: cents,
          refunded_on: this.data.refundDate,
          request_id: uuid(),
        })
        wx.showToast({ title: '退款已记录', icon: 'success' })
      }
      this.setData({ refundModalOpen: false })
      this.load()
    } catch (error) {
      wx.showToast({ title: (error as Error).message, icon: 'none' })
    } finally {
      this.setData({ refundSaving: false })
    }
  },
  remove() { wx.showModal({ title: '移入回收站？', content: '账单及其有效退款将不计入统计，可稍后恢复。', success: async result => { if (result.confirm) { await request(`/api/transactions/${this.data.id}`, 'DELETE'); this.load() } } }) },
  async restore() { try { await request(`/api/transactions/${this.data.id}/restore`, 'POST'); this.load() } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) } },
  back() { wx.navigateBack() },
})
