import React from 'react';

export function BrandMark({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Price tag body */}
      <path
        d="M19.2 4.5H10.5C8.29 4.5 6.5 6.29 6.5 8.5V17.2C6.5 18.26 6.92 19.28 7.67 20.03L18.17 30.53C19.73 32.09 22.27 32.09 23.83 30.53L31.03 23.33C32.59 21.77 32.59 19.23 31.03 17.67L20.53 7.17C19.78 6.42 18.76 6 17.7 6"
        stroke="#231426"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="#FAF7F2"
      />
      {/* Tag eyelet */}
      <circle cx="12.2" cy="10.2" r="2.1" fill="#C84B17" />
      {/* Four-point compass rose / needle inside price tag */}
      <path
        d="M20.5 14.5L22.1 19.4L27 21L22.1 22.6L20.5 27.5L18.9 22.6L14 21L18.9 19.4L20.5 14.5Z"
        fill="#4F52FF"
      />
      {/* Warm brass/burnt-orange center pivot */}
      <circle cx="20.5" cy="21" r="1.6" fill="#FAF7F2" />
    </svg>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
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
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Thrift Pilot ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendly = `Database ${parsed.operationType || 'operation'} issue on ${parsed.path || 'record'}: ${parsed.error}`;
        }
      } catch {
        // plain string message
      }
      return (
        <div className="min-h-screen bg-[#FAF7F2] text-[#231426] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E5DDD2] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <BrandMark className="w-8 h-8" />
              <h1 className="font-display text-xl font-bold">Something went sideways</h1>
            </div>
            <p className="text-sm text-[#645269] break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] rounded-xl bg-[#4F52FF] text-white font-medium text-sm px-4 py-2.5 hover:bg-[#3B3EE6] transition-colors"
            >
              Reload Thrift Pilot
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
