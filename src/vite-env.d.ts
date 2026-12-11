/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare global {
  interface Window {
    __SYMPHONY_MOUNTED__?: boolean;
    symphonyDesktop?: {
      isDesktop?: boolean;
      platform?: string;
      onPowerStateChange?: (
        callback: (evt: { screenOn: boolean; idleMs?: number }) => void
      ) => () => void;
    };
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: string;
    }) => Promise<FileSystemDirectoryHandle>;
    FileSystemObserver?: new (callback: () => void) => {
      observe: (
        handle: FileSystemDirectoryHandle,
        options?: { recursive?: boolean }
      ) => Promise<void>;
      disconnect: () => void;
    };
  }
}

declare module 'react' {
  interface InputHTMLAttributes<T> {
    webkitdirectory?: string;
    directory?: string;
  }
}

export {};
