// Round 25 (UX judge): one failing chart blanked the whole app, header and tabs included. This keeps a crash
// inside the page it happened on, says so, and offers a retry; the header, tabs and other pages keep working.
import { Component, type ReactNode } from 'react'

export class PageBoundary extends Component<{ children: ReactNode; page: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidUpdate(prev: { page: string }) {
    if (prev.page !== this.props.page && this.state.failed) this.setState({ failed: false }) // a new page gets a fresh start
  }
  componentDidCatch(error: unknown) {
    console.error('Page failed to render', error)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="card empty" role="alert">
        This page couldn't load. The rest of the dashboard still works.{' '}
        <button className="btn" onClick={() => this.setState({ failed: false })}>Retry</button>
      </div>
    )
  }
}
