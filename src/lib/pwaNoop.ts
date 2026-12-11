export interface CapacitorPluginLike {
  [method: string]: unknown;
}

export const Capacitor = {
  isNativePlatform(): boolean {
    if (typeof window === 'undefined') return false;
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function') {
      try {
        return Boolean(cap.isNativePlatform());
      } catch {
        return false;
      }
    }
    return false;
  },
  getPlatform(): string {
    if (typeof window === 'undefined') return 'web';
    const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor;
    if (cap && typeof cap.getPlatform === 'function') {
      try {
        return cap.getPlatform();
      } catch {
        return 'web';
      }
    }
    return 'web';
  },
  convertFileSrc(filePath: string): string {
    if (typeof window === 'undefined') return filePath;
    const cap = (window as unknown as { Capacitor?: { convertFileSrc?: (p: string) => string } }).Capacitor;
    if (cap && typeof cap.convertFileSrc === 'function') {
      try {
        return cap.convertFileSrc(filePath);
      } catch {
        return filePath;
      }
    }
    return filePath;
  },
  getPlugins(): Record<string, CapacitorPluginLike> {
    if (typeof window === 'undefined') return {};
    const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, CapacitorPluginLike> } }).Capacitor;
    return cap?.Plugins || {};
  },
};

export function registerPlugin<T = CapacitorPluginLike>(name: string): T | null {
  const plugins = Capacitor.getPlugins();
  return (plugins[name] as T) || null;
}
