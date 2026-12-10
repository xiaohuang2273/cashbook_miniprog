import { downloadFile, request } from '../../services/api'
import { getNavMetrics } from '../../utils/layout'

const nav = getNavMetrics()

Page({
  data: { headerTop: nav.headerTop, headerHeight: nav.headerHeight, lastFile: '', lastFileName: '', importing: false, exporting: false },
  promptShare(title: string, content: string, filePath: string, fileName: string) {
    this.setData({ lastFile: filePath, lastFileName: fileName })
    wx.showModal({
      title,
      content,
      confirmText: '立即分享',
      cancelText: '稍后再说',
      success: (result) => {
        if (result.confirm) this.share()
      },
    })
  },
  async exportJson() {
    if (this.data.exporting) return
    this.setData({ exporting: true })
    try {
      const payload = await request<any>('/api/data/export/json')
      const fileName = `cashbook-backup-${Date.now()}.json`
      const file = `${wx.env.USER_DATA_PATH}/${fileName}`
      wx.getFileSystemManager().writeFile({
        filePath: file,
        data: JSON.stringify(payload, null, 2),
        encoding: 'utf8',
        success: () => {
          this.promptShare(
            'JSON 备份已生成',
            '文件保存在小程序本地沙盒，点击“立即分享”可发送给文件传输助手或自己保存。',
            file,
            fileName,
          )
        },
        fail: () => wx.showToast({ title: '写入备份失败', icon: 'none' }),
      })
    } catch (error) {
      wx.showToast({ title: (error as Error).message, icon: 'none' })
    } finally {
      this.setData({ exporting: false })
    }
  },
  async exportCsv() {
    if (this.data.exporting) return
    this.setData({ exporting: true })
    try {
      const tempFilePath = await downloadFile('/api/data/export/csv')
      const fileName = `cashbook-${Date.now()}.csv`
      const target = `${wx.env.USER_DATA_PATH}/${fileName}`
      wx.getFileSystemManager().saveFile({
        tempFilePath,
        filePath: target,
        success: () => {
          this.promptShare(
            'CSV 已生成',
            '文件保存在小程序本地沙盒，点击“立即分享”发到微信或电脑后可用 Excel 打开。',
            target,
            fileName,
          )
        },
        fail: () => wx.showToast({ title: '保存 CSV 失败', icon: 'none' }),
      })
    } catch (error) {
      wx.showToast({ title: (error as Error).message, icon: 'none' })
    } finally {
      this.setData({ exporting: false })
    }
  },
  share() {
    if (!this.data.lastFile) return wx.showToast({ title: '请先导出文件', icon: 'none' })
    wx.shareFileMessage({
      filePath: this.data.lastFile,
      fileName: this.data.lastFileName || undefined,
      fail: () => wx.showToast({ title: '当前环境不支持分享文件，请在真机使用', icon: 'none' }),
    })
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
