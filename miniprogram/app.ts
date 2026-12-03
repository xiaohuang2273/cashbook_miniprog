import { ensureLogin } from './services/api'

App<IAppOption>({
  globalData: {},
  onLaunch() {
    ensureLogin().catch((error) => console.warn('登录尚未完成', error))
  },
})

interface IAppOption {
  globalData: Record<string, unknown>
}
