import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary] Caught uncaught error in Tager dashboard:', error, errorInfo);
    const msg = String(error?.message || '');
    const isChunkErr =
      error?.name === 'ChunkLoadError' ||
      /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(msg);
    if (isChunkErr && typeof window !== 'undefined') {
      try {
        const key = 'tager_chunk_reload_ts';
        const last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last > 15_000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    }
  }

  public handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-tajawal"
          style={{ fontFamily: "'Tajawal', sans-serif" }}
        >
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-lg p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-pink-50 text-[#D70F64] flex items-center justify-center mx-auto border border-pink-100">
              <AlertTriangle size={28} />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-black text-slate-900">
                حدث خطأ غير متوقع في لوحة التاجر
              </h2>
              <p className="text-xs font-medium text-slate-500 leading-relaxed">
                {this.state.error?.message || 'نعتذر عن حدوث هذا الخطأ. يمكنك إعادة المحاولة أو تحديث الصفحة.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-5 py-2.5 rounded-xl bg-[#D70F64] hover:bg-[#B00C52] text-white text-xs font-extrabold transition-colors flex items-center gap-2 shadow-md shadow-pink-500/20"
              >
                <RefreshCw size={15} />
                <span>إعادة المحاولة</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold transition-colors"
              >
                تحديث الصفحة
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
