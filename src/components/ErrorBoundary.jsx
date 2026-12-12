import { Component } from 'react';
import Icon from './Icons.jsx';

/**
 * Catches render errors in the workspace and shows a recovery screen instead
 * of a blank page. "Try again" re-mounts the subtree; "Reset local data"
 * clears corrupted storage via the `onReset` prop.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleRetry = this.handleRetry.bind(this);
    this.handleReset = this.handleReset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  handleRetry() {
    this.props.onRetry?.();
    this.setState({ error: null });
  }

  async handleReset() {
    await this.props.onReset?.();
    this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto my-16 max-w-lg px-4">
        <div className="surface p-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200">
            <Icon name="alert" className="h-6 w-6" />
          </span>
          <h2 className="font-display mt-4 text-2xl font-semibold">Something went wrong</h2>
          <p className="mt-2 text-sm text-ink-soft dark:text-slate-300">
            The itinerary workspace crashed, but your data is safe in local storage.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-xl bg-stone-900/5 p-3 text-left text-xs text-red-800 dark:bg-white/5 dark:text-red-200">
            {String(this.state.error?.message || this.state.error)}
          </pre>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button type="button" className="btn-primary" onClick={this.handleRetry}>
              <Icon name="restore" /> Try again
            </button>
            {this.props.onReset && (
              <button type="button" className="btn-outline" onClick={this.handleReset}>
                Reset local data
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
