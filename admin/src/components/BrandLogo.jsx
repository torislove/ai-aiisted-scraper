import React from 'react';
import HeroBrandLockup from '../../../shared/ui/HeroBrandLockup';

export default function BrandLogo({ size = 30, onDark = false }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <HeroBrandLockup compact={size <= 32} theme={onDark ? 'dark' : 'light'} />
      <span style={{ color: onDark ? '#fbbf24' : '#92400e', fontSize: 11, fontWeight: 750 }}>
        Master Admin
      </span>
    </div>
  );
}
