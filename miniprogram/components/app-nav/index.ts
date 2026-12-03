Component({
  properties: { current: { type: String, value: '' } },
  methods: {
    go(event: WechatMiniprogram.TouchEvent) {
      const page = event.currentTarget.dataset.page as string
      wx.reLaunch({ url: `/pages/${page}/index` })
    },
  },
})
