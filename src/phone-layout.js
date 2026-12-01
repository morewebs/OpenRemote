import { createContext, useContext, useSyncExternalStore } from 'react'
import { isMobile } from './platform.js'

// Layout is independent of the platform. A narrow browser shares the
// native phone controls without gaining access to Android or Tauri APIs.
export const PhoneLayoutContext = createContext(false)
export const PHONE_WEB_QUERY = '(max-width: 639px)'

export function usePhoneLayout() {
  const narrowWeb = useContext(PhoneLayoutContext)
  return isMobile || narrowWeb
}

function watchWidth(onChange) {
  const media = window.matchMedia(PHONE_WEB_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function useNarrowWeb() {
  return useSyncExternalStore(watchWidth, () => window.matchMedia(PHONE_WEB_QUERY).matches, () => false)
}
