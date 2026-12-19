const DEFAULT_API_URL = 'http://127.0.0.1:3001/api'
const STORAGE_KEY = 'retail_crm_api_url'

type DesktopRuntimeWindow = Window & {
  retailCrmDesktop?: { apiUrl?: string }
}

function isTrustedDesktopApiUrl(apiUrl: string): boolean {
  try {
    const parsed = new URL(apiUrl)
    return parsed.protocol === 'http:' &&
      parsed.hostname === '127.0.0.1' &&
      parsed.port !== '' &&
      parsed.pathname === '/api' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash
  } catch {
    return false
  }
}

export function getApiUrl(): string {
  if (typeof window !== 'undefined') {
    const apiUrl = (window as DesktopRuntimeWindow).retailCrmDesktop?.apiUrl
    if (apiUrl) {
      if (!isTrustedDesktopApiUrl(apiUrl)) {
        throw new Error('The desktop app provided an invalid API URL')
      }
      return apiUrl
    }

    window.sessionStorage.removeItem(STORAGE_KEY)
  }

  return process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL
}

