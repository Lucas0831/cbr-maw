import type React from 'react';

const SKELETON_WIDTHS = ['w-[126px]', 'w-[162px]', 'w-[112px]'];

/** 输入框上方的动态追问建议；loading 时只给骨架，不显示任何写死问题。 */
export const SuggestionChips: React.FC<{
  questions: string[];
  loading: boolean;
  onPick: (question: string) => void;
  disabled?: boolean;
  className?: string;
}> = ({ questions, loading, onPick, disabled, className }) => {
  if (!loading && questions.length === 0) return null;

  return (
    <div className={`flex flex-wrap gap-1.5 ${className ?? ''}`}>
      {loading
        ? SKELETON_WIDTHS.map((width) => (
            <span
              key={width}
              className={`h-6 animate-pulse rounded-full bg-[var(--surface-inset)] ${width}`}
            />
          ))
        : questions.map((question) => (
            <button
              key={question}
              type="button"
              disabled={disabled}
              onClick={() => onPick(question)}
              className="rounded-full border border-[var(--border-default)] bg-[var(--surface-elevated)] px-2.5 py-1 text-meta leading-relaxed text-[var(--text-secondary)] transition-colors duration-[var(--dur-fast)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-45"
            >
              {question}
            </button>
          ))}
    </div>
  );
};
