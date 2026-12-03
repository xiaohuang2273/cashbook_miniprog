import { request } from '../../services/api'
import { iconPath, money } from '../../utils/format'

Page({
  data: { tab: 'categories', categories: [] as any[], tags: [] as any[], payments: [] as any[], trash: [] as any[] },
  onLoad(query: Record<string,string>) { this.setData({ tab: query.tab || 'categories' }); this.load() },
  async load() {
    try {
      const [bootstrap, deleted] = await Promise.all([request<any>('/api/bootstrap'), request<any>('/api/transactions?include_deleted=true&limit=1000')])
      const categoryMap = new Map<string, any>(bootstrap.categories.map((x:any)=>[x.id,x]))
      this.setData({
        categories: bootstrap.categories.map((x:any)=>({ ...x, iconPath: iconPath(x.icon), typeText:x.type==='EXPENSE'?'支出':'收入', levelText:x.parent_id?'二级分类':'一级分类' })),
        tags: bootstrap.tags, payments: bootstrap.payment_methods,
        trash: deleted.items.filter((x:any)=>x.deleted_at).map((x:any)=>({ ...x, categoryName:categoryMap.get(x.category_id)?.name, amountText:money(x.amount_cents) })),
      })
    } catch(error) { wx.showToast({title:(error as Error).message,icon:'none'}) }
  },
  switchTab(event:WechatMiniprogram.TouchEvent){this.setData({tab:event.currentTarget.dataset.tab})},
  editCategory(event:WechatMiniprogram.TouchEvent){const item=this.data.categories.find((x:any)=>x.id===event.currentTarget.dataset.id);this.prompt('分类名称',item.name,async name=>{await request(`/api/categories/${item.id}`,'PUT',{...item,name});this.load()})},
  toggleCategory(event:WechatMiniprogram.TouchEvent){const item=this.data.categories.find((x:any)=>x.id===event.currentTarget.dataset.id);request(`/api/categories/${item.id}`,'PUT',{...item,is_active:!item.is_active}).then(()=>this.load()).catch(error=>wx.showToast({title:error.message,icon:'none'}))},
  addCategory(event:WechatMiniprogram.TouchEvent){const type=event.currentTarget.dataset.type;this.prompt(type==='EXPENSE'?'新增支出分类':'新增收入分类','',async name=>{await request('/api/categories','POST',{name,color:type==='EXPENSE'?'#FFD84D':'#A8D94F',is_active:true,type,parent_id:null,icon:type==='EXPENSE'?'receipt-text':'wallet',sort_order:this.data.categories.length});this.load()})},
  addSubCategory(){const roots=this.data.categories.filter((x:any)=>!x.parent_id&&x.is_active);wx.showActionSheet({itemList:roots.map((x:any)=>`${x.typeText} · ${x.name}`),success:result=>{const parent=roots[result.tapIndex];this.prompt(`新增“${parent.name}”子分类`,'',async name=>{await request('/api/categories','POST',{name,color:parent.color,is_active:true,type:parent.type,parent_id:parent.id,icon:parent.icon,sort_order:this.data.categories.filter((x:any)=>x.parent_id===parent.id).length});this.load()})}})},
  editTag(event:WechatMiniprogram.TouchEvent){const item=this.data.tags.find((x:any)=>x.id===event.currentTarget.dataset.id);this.prompt('标签名称',item.name,async name=>{await request(`/api/tags/${item.id}`,'PUT',{name,color:item.color,is_active:item.is_active});this.load()})},
  toggleTag(event:WechatMiniprogram.TouchEvent){const item=this.data.tags.find((x:any)=>x.id===event.currentTarget.dataset.id);request(`/api/tags/${item.id}`,'PUT',{name:item.name,color:item.color,is_active:!item.is_active}).then(()=>this.load())},
  addTag(){this.prompt('新增标签','',async name=>{await request('/api/tags','POST',{name,color:'#A8D94F',is_active:true});this.load()})},
  editPayment(event:WechatMiniprogram.TouchEvent){const item=this.data.payments.find((x:any)=>x.id===event.currentTarget.dataset.id);this.prompt('支付方式名称',item.name,async name=>{await request(`/api/payment-methods/${item.id}`,'PUT',{name,sort_order:item.sort_order,is_active:item.is_active});this.load()})},
  togglePayment(event:WechatMiniprogram.TouchEvent){const item=this.data.payments.find((x:any)=>x.id===event.currentTarget.dataset.id);request(`/api/payment-methods/${item.id}`,'PUT',{name:item.name,sort_order:item.sort_order,is_active:!item.is_active}).then(()=>this.load())},
  addPayment(){this.prompt('新增支付方式','',async name=>{await request('/api/payment-methods','POST',{name,sort_order:this.data.payments.length,is_active:true});this.load()})},
  prompt(title:string,value:string,submit:(value:string)=>Promise<void>){wx.showModal({title,editable:true,placeholderText:value,success:async result=>{if(!result.confirm)return;const name=(result.content||'').trim();if(!name)return wx.showToast({title:'名称不能为空',icon:'none'});try{await submit(name)}catch(error){wx.showToast({title:(error as Error).message,icon:'none'})}}})},
  restore(event:WechatMiniprogram.TouchEvent){const id=event.currentTarget.dataset.id;request(`/api/transactions/${id}/restore`,'POST').then(()=>{wx.showToast({title:'已恢复',icon:'success'});this.load()}).catch(error=>wx.showToast({title:error.message,icon:'none'}))},
  back(){wx.navigateBack()},
})
