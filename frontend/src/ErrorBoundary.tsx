import { Component, type ReactNode } from 'react'
import { report } from './report'

/** Shows a way out when something crashes, instead of a blank page. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    report(error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="notice" role="alert">
        <p>Something went wrong. Work that was already saved is still in this browser. We may get a short technical report, without your drawings.</p>
        <button type="button" className="button" onClick={() => location.reload()}>Reload</button>
        <button type="button" className="button" onClick={() => location.assign(location.pathname)}>Back to projects</button>
      </div>
    )
  }
}
