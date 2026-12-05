import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getCurrentLanguage } from '../../contexts/LanguageContext';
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
    const isEn = getCurrentLanguage() === 'en';
    return {
      hasError: true,
      message: parseArabicError(
        error,
        isEn
          ? 'An unexpected error occurred while displaying the page.'
          : 'حدث خطأ غير متوقع أثناء عرض الصفحة.',
      ),
    };
  }

  componentDidCatch(error: Error) {
    console.error('ERIZQ ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      const isEn = getCurrentLanguage() === 'en';
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F5F2] p-6">
          <div className="w-full max-w-md rounded-xl border border-[#E6E3DC] bg-white p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#B91C1C]/10 text-[#B91C1C]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-bold text-[#161513]">
              {isEn ? 'Unable to complete action' : 'تعذر إكمال العملية'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#6E6A63]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#111111] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#262421]"
            >
              <RefreshCw className="h-4 w-4" />
              <span>{isEn ? 'Reload Application' : 'إعادة تحميل النظام'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
