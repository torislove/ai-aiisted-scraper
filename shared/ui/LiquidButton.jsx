import React from 'react';
import './button.css';

const SIZES = {
  xs: 28,
  sm: 32,
  md: 38,
  lg: 44,
  xl: 50
};

const ICON_SIZE = {
  xs: 12,
  sm: 13,
  md: 15,
  lg: 16,
  xl: 18
};

export default function LiquidButton({
  children,
  onClick,
  type = 'button',
  variant = 'primary',
  size = 'md',
  icon: Icon,
  iconRight: IconRight,
  pulse = false,
  disabled = false,
  badge = null,
  className = '',
  style = {},
  title,
  ariaLabel,
  guideTarget
}) {
  const px = SIZES[size] || SIZES.md;
  const iconPx = ICON_SIZE[size] || ICON_SIZE.md;

  return (
    <button
      type={type}
      title={title}
      aria-label={ariaLabel}
      data-guide-target={guideTarget}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={`lp-btn lp-btn--${variant} lp-btn--${size} ${pulse ? 'lp-btn--pulse' : ''} ${className}`}
      style={{ minHeight: px, ...style }}
    >
      {Icon && <Icon size={iconPx} className="lp-btn__icon" aria-hidden="true" />}
      <span className="lp-btn__label">{children}</span>
      {badge != null && <span className="lp-btn__badge lp-tabular">{badge}</span>}
      {IconRight && <IconRight size={iconPx} className="lp-btn__icon" aria-hidden="true" />}
    </button>
  );
}
