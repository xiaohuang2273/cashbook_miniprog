import { API_BASE_URL, DEV_OPENID } from '../config'

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'
let loginPromise: Promise<string> | null = null

function rawRequest<T>(path: string, method: HttpMethod, data?: WechatMiniprogram.IAnyObject | string | ArrayBuffer, token?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}${path}`,
      method,
      data,
      header: token ? { Authorization: `Bearer ${token}` } : {},
      success: (response) => {
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.data as T)
        else reject(new Error((response.data as { detail?: string })?.detail || `请求失败（${response.statusCode}）`))
      },
      fail: () => reject(new Error('无法连接账本服务器，请检查网络与服务地址')),
    })
  })
}

export async function ensureLogin(force = false): Promise<string> {
  const cached = wx.getStorageSync('cashbook-token') as string
  if (cached && !force) return cached
  if (loginPromise) return loginPromise
  loginPromise = (async () => {
    let result: { access_token: string }
    if (API_BASE_URL.includes('127.0.0.1') || API_BASE_URL.includes('localhost')) {
      result = await rawRequest('/api/auth/dev-login', 'POST', { openid: DEV_OPENID })
    } else {
      const login = await wx.login()
      result = await rawRequest('/api/auth/login', 'POST', { code: login.code })
    }
    wx.setStorageSync('cashbook-token', result.access_token)
    return result.access_token
  })().finally(() => { loginPromise = null })
  return loginPromise
}

export async function request<T>(path: string, method: HttpMethod = 'GET', data?: WechatMiniprogram.IAnyObject | string | ArrayBuffer): Promise<T> {
  let token = await ensureLogin()
  try {
    return await rawRequest<T>(path, method, data, token)
  } catch (error) {
    if ((error as Error).message.includes('登录')) {
      token = await ensureLogin(true)
      return rawRequest<T>(path, method, data, token)
    }
    throw error
  }
}

function rawDownload(path: string, token: string): Promise<{ statusCode: number; tempFilePath: string }> {
  return new Promise((resolve, reject) => {
    wx.downloadFile({
      url: `${API_BASE_URL}${path}`,
      header: { Authorization: `Bearer ${token}` },
      success: (response) => resolve({ statusCode: response.statusCode, tempFilePath: response.tempFilePath }),
      fail: () => reject(new Error('无法连接账本服务器，请检查网络与服务地址')),
    })
  })
}

export async function downloadFile(path: string): Promise<string> {
  let token = await ensureLogin()
  let response = await rawDownload(path, token)
  if (response.statusCode === 401) {
    token = await ensureLogin(true)
    response = await rawDownload(path, token)
  }
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(`下载失败（${response.statusCode}）`)
  }
  return response.tempFilePath
}

export const apiBaseUrl = API_BASE_URL
