import { createElement } from 'react';

export default function EmptyState({
  title,
  description,
  compact = false,
  children = null,
  titleTag: TitleTag = 'h3'
}) {
  return (
    <div className={`empty-state ${compact ? 'empty-state--compact' : ''}`}>
      {createElement(TitleTag, { className: 'empty-state__title' }, title)}
      <p>{description}</p>
      {children}
    </div>
  );
}
