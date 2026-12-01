import { useId, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

export default function OverlapConnections({ container, pairs, visibleIds }: { container: RefObject<HTMLDivElement | null>; pairs: [string, string][]; visibleIds: string[] }) {
  const markerId = `overlap-${useId().replace(/:/g, '')}`;
  const [drawing, setDrawing] = useState({ width: 0, height: 0, paths: [] as { key: string; path: string }[] });
  const pairsKey = JSON.stringify(pairs);
  const visibleKey = JSON.stringify(visibleIds);

  useLayoutEffect(() => {
    const grid = container.current;
    if (!grid) return;
    let frame = 0;
    function measure() {
      if (!grid) return;
      const origin = grid.getBoundingClientRect();
      const cards = new Map(Array.from(grid.querySelectorAll<HTMLElement>('[data-meeting-id]')).map(card => {
        const rect = card.getBoundingClientRect();
        return [card.dataset.meetingId!, { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top, center: (rect.left + rect.right) / 2 - origin.left }] as const;
      }));
      const paths: { key: string; path: string }[] = [];
      for (const [first, second] of JSON.parse(pairsKey) as [string, string][]) {
        let a = cards.get(first);
        let b = cards.get(second);
        if (!a || !b) continue;
        if (a.top > b.top || (Math.abs(a.top - b.top) < 2 && a.left > b.left)) [a, b] = [b, a];
        let path: string;
        if (Math.abs(a.top - b.top) < 2) {
          const between = [...cards.values()].some(card => Math.abs(card.top - a!.top) < 2 && card.left > a!.left && card.left < b!.left);
          if (!between) {
            const middle = (a.top + a.bottom) / 2;
            // Account for the rounded 1.8px marker stroke to leave a visible 1px gap.
            const tipGap = 1 + 1.8 / 2;
            path = `M ${a.right + tipGap} ${middle} H ${b.left - tipGap}`;
          } else {
            const lane = Math.max(2, a.top - 9);
            path = `M ${a.center} ${a.top + 4} V ${lane} H ${b.center} V ${b.top + 4}`;
          }
        } else {
          const firstLane = a.bottom + 8;
          const lastLane = b.top - 8;
          const intermediate = [...cards.values()].some(card => card.top > a!.top + 2 && card.top < b!.top - 2);
          path = intermediate
            ? `M ${a.center} ${a.bottom - 4} V ${firstLane} H ${origin.width - 9} V ${lastLane} H ${b.center} V ${b.top + 4}`
            : `M ${a.center} ${a.bottom - 4} V ${(a.bottom + b.top) / 2} H ${b.center} V ${b.top + 4}`;
        }
        paths.push({ key: JSON.stringify([first, second]), path });
      }
      const next = { width: origin.width, height: origin.height, paths };
      setDrawing(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(grid);
    grid.querySelectorAll('[data-meeting-id]').forEach(card => observer.observe(card));
    window.addEventListener('resize', schedule);
    measure();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('resize', schedule); };
  }, [container, pairsKey, visibleKey]);

  if (!drawing.paths.length || !drawing.width || !drawing.height) return null;
  return <svg className="overlap-connections" width={drawing.width} height={drawing.height} viewBox={`0 0 ${drawing.width} ${drawing.height}`} aria-hidden="true">
    <defs><marker id={markerId} markerWidth="8" markerHeight="8" refX="5" refY="4" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M 1 1 L 5 4 L 1 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></marker></defs>
    {drawing.paths.map(item => <path key={item.key} d={item.path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" markerStart={`url(#${markerId})`} markerEnd={`url(#${markerId})`}/>) }
  </svg>;
}
