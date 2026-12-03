Page({ data: { items: [
  { title: '预算管理', note: '总预算与分类预算', icon: 'wallet', page: 'budget' },
  { title: '常用模板', note: '快速预填，不自动入账', icon: 'receipt-text', page: 'templates' },
  { title: '分类、标签与支付方式', note: '排序、重命名与停用', icon: 'settings', page: 'settings' },
  { title: '数据管理', note: 'JSON 无损备份与 CSV 导出', icon: 'download', page: 'backup' },
  { title: '回收站', note: '恢复已删除账单', icon: 'rotate-ccw', page: 'settings?tab=trash' },
] }, go(event: WechatMiniprogram.TouchEvent) { const target = String(event.currentTarget.dataset.page); const [page, query] = target.split('?'); wx.navigateTo({ url: `/pages/${page}/index${query ? '?'+query : ''}` }) } })
