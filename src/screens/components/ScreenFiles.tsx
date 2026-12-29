import { Component, type ReactNode, Suspense } from 'react'
import { MissingScreen, reloadOnce } from '../../update'

interface Props {
  children: ReactNode
  onMissing?: () => void
}

/**
 * Holds a screen whose code is read when it opens. If that code can't be read, the app starts again in its new version.
 * Only a screen that is being shown does this: reading one ahead of time may fail without disturbing what he is typing.
 */
export class ScreenFiles extends Component<Props, { error: unknown }> {
  state = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  componentDidCatch(error: unknown) {
    if (error instanceof MissingScreen) (this.props.onMissing ?? reloadOnce)()
  }

  render() {
    const { error } = this.state
    if (!error) return <Suspense fallback={null}>{this.props.children}</Suspense>
    if (!((error as unknown) instanceof MissingScreen)) throw error
    return <p role="alert" className="text-muted">This screen could not be opened. Check the connection, then close the app and open it again.</p>
  }
}
