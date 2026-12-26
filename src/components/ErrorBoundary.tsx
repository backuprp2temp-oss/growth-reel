import { Component, ErrorInfo, ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred in the studio.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('GrowthReel ErrorBoundary:', error, info);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#0b0c0e] p-6 text-center text-zinc-100">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111316] p-7 shadow-2xl">
            <h1 className="text-lg font-bold tracking-tight text-white">Something went wrong</h1>
            <p className="mt-2 text-sm text-zinc-400">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="studio-focus mt-5 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
            >
              <RotateCcw className="h-4 w-4" />
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
