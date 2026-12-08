import React from 'react';
import { C } from '../theme.js';

/**
 * Proteção contra erro na interface: um erro numa parte da tela (uma aba do editor, por
 * exemplo) mostra um aviso no lugar dela, em vez de apagar o app inteiro (tela vazia).
 * `full`: o app todo (oferece recarregar). `resetKey`: muda → tenta de novo (ex.: trocar de aba).
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[Riseframe] erro na tela:', error, info?.componentStack);
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { full, label = 'esta parte da tela' } = this.props;
    const msg = String(error?.message || error).slice(0, 220);
    const btn = { padding: '8px 14px', borderRadius: 9, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.06)', color: C.text, fontSize: 13, fontWeight: 650, fontFamily: 'inherit', cursor: 'pointer' };
    return (
      <div role="alert" data-error-boundary style={{ margin: full ? '12vh auto' : 0, maxWidth: full ? 520 : 'none', padding: 16, borderRadius: 12, border: `1px solid ${C.red || '#F0526B'}55`, background: 'rgba(240,82,107,0.08)', color: C.text, display: 'grid', gap: 10, fontSize: 13.5 }}>
        <b style={{ fontSize: 15 }}>Algo deu errado em {label}</b>
        <span style={{ color: C.muted, lineHeight: 1.45 }}>Suas edições continuam salvas. Tente de novo; se continuar, recarregue o app.</span>
        <code style={{ fontSize: 11.5, color: C.faint, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg}</code>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!full && <button type="button" onClick={() => this.setState({ error: null })} style={btn}>Tentar de novo</button>}
          <button type="button" onClick={() => window.location.reload()} style={btn}>Recarregar o app</button>
        </div>
      </div>
    );
  }
}
