import React from 'react';
import SearchRow from './SearchRow';

export default function SearchSection({
  group,
  startIndex = 0,
  activeIndex = -1,
  typedQuery = '',
  onSelect,
  onHover
}) {
  if (!group || !Array.isArray(group.items) || group.items.length === 0) return null;

  return (
    <section className="os-section" aria-label={group.label}>
      <div className="os-section__head">
        <span>{group.label}</span>
        <span className="os-section__count">{group.items.length}</span>
      </div>
      <div className="os-section__items">
        {group.items.map((item, i) => {
          const index = startIndex + i;
          return (
            <SearchRow
              key={item.id || `${group.id}-${i}`}
              item={item}
              index={index}
              active={index === activeIndex}
              typedQuery={typedQuery}
              onSelect={onSelect}
              onHover={onHover}
            />
          );
        })}
      </div>
    </section>
  );
}
