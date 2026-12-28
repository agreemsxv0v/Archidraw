import { Component, type ReactNode } from 'react'

/** Shows a way out when something crashes, instead of a blank page. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="notice" role="alert">
        <p>Something went wrong. Work that was already saved is still in this browser.</p>
        <button type="button" className="button" onClick={() => location.reload()}>Reload</button>
        <button type="button" className="button" onClick={() => location.assign(location.pathname)}>Back to projects</button>
      </div>
    )
  }
}
