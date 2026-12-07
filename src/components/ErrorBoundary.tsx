import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'Unknown error' };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught app error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0E141B] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#141E2B] border border-emerald-500/25 rounded-2xl p-6 space-y-4 shadow-2xl">
            <h2 className="font-display text-2xl font-semibold text-emerald-200">
              केही समस्या आयो · Something went wrong
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              खेल लोड गर्दा प्राविधिक समस्या देखियो। कृपया पृष्ठ रिफ्रेस गरेर पुन: प्रयास गर्नुहोस्।
            </p>
            <div className="p-3 rounded-lg bg-black/40 border border-white/10 text-xs font-mono text-emerald-300/80 break-all max-h-32 overflow-y-auto">
              {this.state.errorMessage}
            </div>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-sm transition-colors cursor-pointer"
            >
              पुन: लोड गर्नुहोस् · Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
