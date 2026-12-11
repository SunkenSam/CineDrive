import React, { useEffect, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { TitleRecord, UserStateRecord } from '../types';
import { PosterCard } from './PosterCard';

interface VirtualPosterGridProps {
  titles: TitleRecord[];
  userStateMap: Map<string, UserStateRecord>;
  watchedCountMap: Map<string, number>;
}

export const VirtualPosterGrid: React.FC<VirtualPosterGridProps> = ({
  titles,
  userStateMap,
  watchedCountMap,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(5);
  const [rowHeight, setRowHeight] = useState(310);

  useEffect(() => {
    const updateLayout = () => {
      const width = containerRef.current?.clientWidth || window.innerWidth - 96;
      const gap = width >= 768 ? 18 : 14;
      const minCardWidth = width >= 768 ? 152 : 138;
      const cols = Math.max(2, Math.floor((width + gap) / (minCardWidth + gap)));
      const cardW = (width - gap * (cols - 1)) / cols;
      // 2:3 poster + ~52px text metadata + row gap
      const estimatedRowH = Math.round(cardW * 1.5 + 56 + gap);
      setColumns(cols);
      setRowHeight(estimatedRowH);
    };

    updateLayout();
    const ro = new ResizeObserver(updateLayout);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', updateLayout);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateLayout);
    };
  }, []);

  const rowCount = Math.ceil(titles.length / columns);

  const virtualizer = useWindowVirtualizer({
    count: rowCount,
    estimateSize: () => rowHeight,
    overscan: 4,
    scrollMargin: containerRef.current?.offsetTop ?? 0,
  });

  // For smaller libraries (< 120 items), CSS grid renders with zero measurement jitter
  if (titles.length <= 120) {
    return (
      <div
        ref={containerRef}
        className="grid gap-4 md:gap-[18px]"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(144px, 1fr))' }}
      >
        {titles.map((title) => (
          <PosterCard
            key={title.id}
            title={title}
            userState={userStateMap.get(title.id)}
            watchedEpisodesCount={watchedCountMap.get(title.id) || 0}
          />
        ))}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="w-full relative">
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const startIdx = virtualRow.index * columns;
          const rowTitles = titles.slice(startIdx, startIdx + columns);

          return (
            <div
              key={virtualRow.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)`,
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              }}
              className="grid gap-4 md:gap-[18px]"
            >
              {rowTitles.map((title) => (
                <PosterCard
                  key={title.id}
                  title={title}
                  userState={userStateMap.get(title.id)}
                  watchedEpisodesCount={watchedCountMap.get(title.id) || 0}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
};
