import { Component, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
  // called before the children are mounted again.
  readonly onReset: () => void;
}

// react only offers error boundaries as classes.
export class ErrorBoundary extends Component<ErrorBoundaryProps, { readonly error: Error | null }> {
  override state: { readonly error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  private recover = () => {
    this.props.onReset();
    this.setState({ error: null });
  };

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <div className="data-error pg-crash" role="alert">
      <h2>The playground stopped working</h2>
      <p>Something on this page failed: {error.message}</p>
      <p>Starting over loads the Bell pair. Your current circuit is lost unless you have a link to it.</p>
      <button type="button" onClick={this.recover}>Start over</button>
    </div>;
  }
}
