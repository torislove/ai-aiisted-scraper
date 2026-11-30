import React from 'react';

export default function SearchFooter({ count = 0 }) {
  return (
    <div className="os-foot">
      <span className="os-foot__keys">
        <kbd>↑</kbd><kbd>↓</kbd> navigate
        <span className="os-foot__sep" aria-hidden="true">·</span>
        <kbd>↵</kbd> select
        <span className="os-foot__sep" aria-hidden="true">·</span>
        <kbd>esc</kbd> close
      </span>
      <span className="os-foot__right">
        {count > 0 ? `${count} suggestion${count === 1 ? '' : 's'}` : 'Press / to focus'}
      </span>
    </div>
  );
}
