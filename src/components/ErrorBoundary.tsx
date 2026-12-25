import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import { clearAuthSession } from '../services/security';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected application startup or rendering error.',
      errorStack: error?.stack ? String(error.stack).split('\n').slice(0, 6).join('\n') : '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[MY ERP SHOP ErrorBoundary] Caught runtime error:', error, info?.componentStack);
  }

  private handleReload = () => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false, errorMessage: '', errorStack: '' });
    }
  };

  private handleResetSessionAndReload = () => {
    try {
      // Clears ONLY local browser login/session state; NEVER modifies Firestore or backups.
      clearAuthSession();
    } catch {
      // Ignore storage errors
    }
    this.handleReload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1 min-w-0">
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                MY ERP SHOP — Startup / Display Recovery
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                A browser or data initialization error interrupted the screen. Your existing Firestore cloud records and backup files remain completely intact and untouched.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-xs text-rose-900 dark:text-rose-200 space-y-1.5">
            <div className="font-bold">Diagnostic Detail:</div>
            <div className="font-mono text-[11px] break-words">{this.state.errorMessage}</div>
          </div>

          <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-800 dark:text-emerald-200 font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>Safe Recovery: Reloading or resetting this browser&apos;s login session never deletes or overwrites Firestore data.</span>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 min-w-[140px] py-2.5 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black text-xs shadow transition flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Reload MY ERP SHOP
            </button>
            <button
              type="button"
              onClick={this.handleResetSessionAndReload}
              className="flex-1 min-w-[160px] py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs transition flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              Reset Local Session &amp; Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }
}
