import './lib/polyfills';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { Capacitor } from './lib/pwaNoop';

function isNativeOrEmbeddedRuntime(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // Ignore
  }
  if (typeof window === 'undefined') return true;
  if (window.symphonyDesktop?.isDesktop) return true;
  if (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent || '')) return true;
  const proto = window.location.protocol;
  return proto === 'file:' || proto === 'capacitor:' || proto === 'content:';
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (isNativeOrEmbeddedRuntime()) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Captured by error boundary UI
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            backgroundColor: '#09090b',
            color: '#f4f4f5',
            padding: '24px',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: '12px',
          }}
        >
          <h1 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
            Fang of Justice failed to render
          </h1>
          <p
            style={{
              fontSize: '13px',
              color: '#a1a1aa',
              margin: 0,
              wordBreak: 'break-word',
            }}
          >
            {this.state.error.message || 'Unknown startup error'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: '8px',
              alignSelf: 'flex-start',
              padding: '10px 16px',
              borderRadius: '10px',
              backgroundColor: '#7c3aed',
              color: '#ffffff',
              border: 'none',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            Reload App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

window.__SYMPHONY_MOUNTED__ = true;
createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
