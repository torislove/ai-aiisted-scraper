import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default class ConsoleBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[AdminConsole] view crashed', error, info);
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="ac-boundary" role="alert">
          <span className="ac-boundary-icon"><AlertTriangle size={22} /></span>
          <h2>This view hit a data problem</h2>
          <p>The rest of the console is safe. Refresh the view to reconnect to the live engine.</p>
          <button type="button" className="ac-btn ac-btn--gold" onClick={() => window.location.reload()}>
            <RefreshCw size={14} /> Reload console
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
