export interface NavMetrics {
  headerTop: number
  headerHeight: number
  tabPageTop: number
  bottomInset: number
}

export function getNavMetrics(): NavMetrics {
  try {
    const win = wx.getWindowInfo()
    const menu = wx.getMenuButtonBoundingClientRect()
    const statusBar = win.statusBarHeight || 24
    const headerTop = menu.top || statusBar + 6
    const headerHeight = menu.height || 32
    const capsuleBottom = menu.bottom || headerTop + headerHeight
    const bottomInset = Math.max((win.screenHeight || win.windowHeight) - (win.safeArea?.bottom || win.windowHeight), 0)
    return {
      headerTop,
      headerHeight,
      tabPageTop: capsuleBottom + 8,
      bottomInset,
    }
  } catch {
    return {
      headerTop: 44,
      headerHeight: 32,
      tabPageTop: 84,
      bottomInset: 16,
    }
  }
}
