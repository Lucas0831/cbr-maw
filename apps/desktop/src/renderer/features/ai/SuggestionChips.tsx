import { Button } from '@cbr-maw/design-system';
import { gsap } from 'gsap';
import type React from 'react';
import { useEffect, useRef } from 'react';

const SKELETON_WIDTHS = ['w-[126px]', 'w-[162px]', 'w-[112px]'];

/** 输入框上方的动态追问建议；loading 时只给骨架，不显示任何写死问题。 */
export const SuggestionChips: React.FC<{
  questions: string[];
  loading: boolean;
  onPick: (question: string) => void;
  disabled?: boolean;
  className?: string;
}> = ({ questions, loading, onPick, disabled, className }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const seen = useRef(0);

  useEffect(() => {
    const nodes = rootRef.current?.querySelectorAll<HTMLElement>('[data-suggestion]');
    if (!nodes || nodes.length <= seen.current) {
      seen.current = nodes?.length ?? 0;
      return;
    }
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(
        nodes,
        { opacity: 0, y: 6 },
        { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', stagger: 0.03 },
      );
    }
    seen.current = nodes.length;
  }, [questions]);

  if (!loading && questions.length === 0) return null;

  return (
    <div ref={rootRef} className={`flex flex-wrap gap-1.5 ${className ?? ''}`}>
      {loading
        ? SKELETON_WIDTHS.map((width) => (
            <span
              key={width}
              className={`h-6 animate-pulse rounded-full bg-[var(--surface-inset)] ${width}`}
            />
          ))
        : questions.map((question) => (
            <Button
              key={question}
              data-suggestion
              variant="secondary"
              size="sm"
              disabled={disabled}
              title={question}
              onClick={() => onPick(question)}
              className="h-6 max-w-[240px] rounded-full px-2.5 py-0 text-meta font-normal text-[var(--text-secondary)]"
            >
              <span className="truncate">{question}</span>
            </Button>
          ))}
    </div>
  );
};
