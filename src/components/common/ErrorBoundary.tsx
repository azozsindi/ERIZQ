import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { parseArabicError } from '../../services/firestoreError';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: parseArabicError(error, 'حدث خطأ غير متوقع أثناء عرض الصفحة.'),
    };
  }

  componentDidCatch(error: Error) {
    console.error('ERIZQ ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F5F7F5] p-6">
          <div className="w-full max-w-md rounded-xl border border-[#E2E8E4] bg-white p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#DC3545]/10 text-[#DC3545]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-bold text-[#1E2923]">تعذر إكمال العملية</h1>
            <p className="mt-2 text-sm leading-relaxed text-[#64746C]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#123D2C] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D5B40]"
            >
              <RefreshCw className="h-4 w-4" />
              <span>إعادة تحميل النظام</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
