import { apiBaseUrl, request } from '../../services/api'

Page({
  data: { lastFile: '', importing: false },
  async exportJson() {
    try {
      const payload = await request<any>('/api/data/export/json')
      const file = `${wx.env.USER_DATA_PATH}/cashbook-backup-${Date.now()}.json`
      wx.getFileSystemManager().writeFile({ filePath: file, data: JSON.stringify(payload, null, 2), encoding: 'utf8', success: () => { this.setData({ lastFile: file }); wx.showModal({ title: 'JSON 备份已生成', content: '可点击“分享最近文件”保存到聊天或电脑。', showCancel: false }) }, fail: () => wx.showToast({ title: '写入备份失败', icon: 'none' }) })
    } catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
  },
  exportCsv() {
    const token = wx.getStorageSync('cashbook-token')
    wx.downloadFile({ url: `${apiBaseUrl}/api/data/export/csv`, header: { Authorization: `Bearer ${token}` }, success: response => {
      if (response.statusCode !== 200) return wx.showToast({ title: 'CSV 导出失败', icon: 'none' })
      const target = `${wx.env.USER_DATA_PATH}/cashbook-${Date.now()}.csv`
      wx.getFileSystemManager().saveFile({ tempFilePath: response.tempFilePath, filePath: target, success: () => { this.setData({ lastFile: target }); wx.showModal({ title: 'CSV 已生成', content: '可分享至电脑后使用 Excel 打开。', showCancel: false }) } })
    }, fail: () => wx.showToast({ title: '无法下载 CSV', icon: 'none' }) })
  },
  share() {
    if (!this.data.lastFile) return wx.showToast({ title: '请先导出文件', icon: 'none' })
    wx.shareFileMessage({ filePath: this.data.lastFile, fail: () => wx.showToast({ title: '当前环境不支持分享文件', icon: 'none' }) })
  },
  importJson() {
    wx.chooseMessageFile({ count: 1, type: 'file', extension: ['json'], success: choose => {
      const file = choose.tempFiles[0]
      wx.getFileSystemManager().readFile({ filePath: file.path, encoding: 'utf8', success: async read => {
        try {
          const payload = JSON.parse(read.data as string)
          const preview = await request<any>('/api/data/import/preview', 'POST', { payload })
          const count = preview.counts.transactions || 0
          wx.showModal({ title: '确认整体覆盖？', content: `备份包含 ${count} 笔账单。导入会整体替换当前数据，请确认已导出当前备份。`, confirmColor: '#E94E45', success: async result => {
            if (!result.confirm) return
            this.setData({ importing: true })
            try { await request('/api/data/import', 'POST', { payload, confirm: true }); wx.showToast({ title: '导入完成', icon: 'success' }) }
            catch (error) { wx.showToast({ title: (error as Error).message, icon: 'none' }) }
            finally { this.setData({ importing: false }) }
          } })
        } catch (error) { wx.showToast({ title: error instanceof SyntaxError ? '不是有效的 JSON 文件' : (error as Error).message, icon: 'none' }) }
      } })
    } })
  },
  back() { wx.navigateBack() },
})
