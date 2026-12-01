import { Component } from 'react'

// Pane boundaries retain navigation whenever possible. If the shell itself
// fails, leave the mount empty so the independent HTML recovery UI takes over.
export default class RootBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    console.error('[openremote] the workspace could not be drawn:', error, info.componentStack)
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}
