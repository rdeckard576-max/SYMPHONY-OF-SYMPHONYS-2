import { useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '../lib/pwaNoop';

export type DeviceLayoutMode = 'auto' | 'pc' | 'android';
export type DeviceDimension = 'pc' | 'android';

const STORAGE_KEY = 'symphony_device_layout_mode_v1';

function detectPlatformInfo() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isNativeAndroid: false,
      isAndroidBrowser: false,
      isElectronPc: false,
      isMobileBrowser: false,
    };
  }
  let isNativeAndroid = false;
  try {
    isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    isNativeAndroid = false;
  }
  const ua = navigator.userAgent || '';
  const isAndroidBrowser = /Android/i.test(ua);
  const isElectronPc = /Electron/i.test(ua);
  const isMobileBrowser =
    isAndroidBrowser || /iPhone|iPad|iPod|Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua);

  return {
    isNativeAndroid,
    isAndroidBrowser,
    isElectronPc,
    isMobileBrowser,
  };
}

function resolveDeviceDimension(
  mode: DeviceLayoutMode,
  viewportWidth: number,
  platform: ReturnType<typeof detectPlatformInfo>
): DeviceDimension {
  if (mode === 'android') return 'android';
  if (mode === 'pc') return viewportWidth >= 680 ? 'pc' : 'android';
  if (platform.isNativeAndroid || platform.isAndroidBrowser) return 'android';
  if (platform.isElectronPc) return viewportWidth >= 760 ? 'pc' : 'android';
  if (platform.isMobileBrowser && viewportWidth < 1024) return 'android';
  return viewportWidth >= 900 ? 'pc' : 'android';
}

function loadSavedDeviceLayoutMode(): DeviceLayoutMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'pc' || raw === 'android' || raw === 'auto') return raw;
  } catch {
    // Ignore storage error
  }
  return 'auto';
}

export function useDeviceDimension() {
  const [layoutMode, setLayoutModeState] = useState<DeviceLayoutMode>(() =>
    loadSavedDeviceLayoutMode()
  );
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280
  );
  const platform = useMemo(() => detectPlatformInfo(), []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateWidth = () => {
      setViewportWidth(window.innerWidth || 1280);
    };
    updateWidth();
    window.addEventListener('resize', updateWidth, { passive: true });
    window.addEventListener('orientationchange', updateWidth, { passive: true });
    return () => {
      window.removeEventListener('resize', updateWidth);
      window.removeEventListener('orientationchange', updateWidth);
    };
  }, []);

  const setLayoutMode = useCallback((next: DeviceLayoutMode) => {
    setLayoutModeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore quota error
    }
  }, []);

  const dimension = useMemo(
    () => resolveDeviceDimension(layoutMode, viewportWidth, platform),
    [layoutMode, viewportWidth, platform]
  );

  return {
    layoutMode,
    setLayoutMode,
    dimension,
    isPcDimension: dimension === 'pc',
    isAndroidDimension: dimension === 'android',
    viewportWidth,
    platform,
  };
}
