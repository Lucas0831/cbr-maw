import type React from 'react';

interface ProviderIconProps {
  providerId: string;
  className?: string;
}

export const ProviderIcon: React.FC<ProviderIconProps> = ({ providerId, className = 'size-4' }) => {
  switch (providerId) {
    case 'deepseek':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path
            d="M3.5 11.5C5 7.5 8.5 5.5 12 6.5c2 .6 3.5 2 4.5 3.5-1.4-.2-2.5.3-3.4 1.2-1.4 1.4-3 2.8-5.6 2.8-1.7 0-3.1-.8-4-2.5Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="11.5" cy="9.2" r="1" fill="currentColor" />
        </svg>
      );
    case 'openai':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M10 3.5v4.2m0 4.6v4.2M4.4 6.8l3.6 2.1m4 2.2 3.6 2.1M15.6 6.8 12 8.9m-4 2.2-3.6 2.1"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'anthropic':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path
            d="M6.2 15.5 10 4.5l3.8 11M7.6 11.8h4.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'google':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path
            d="M10 3c.7 3.8 3.2 6.3 7 7-3.8.7-6.3 3.2-7 7-.7-3.8-3.2-6.3-7-7 3.8-.7 6.3-3.2 7-7Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'openrouter':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <circle cx="5" cy="10" r="1.8" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="15" cy="5.5" r="1.8" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="15" cy="14.5" r="1.8" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M6.8 9.3 13.2 6.2M6.8 10.7l6.4 3.1"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'qwen':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <rect x="4.5" y="4.5" width="11" height="11" rx="3.2" stroke="currentColor" strokeWidth="1.5" />
          <path d="M11.2 11.2 15 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'glm':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path
            d="M5 5.5h10L5 14.5h10"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'ark':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path
            d="M3.5 14.8 8 6.2l2.6 4.5 2-3.2 3.9 7.3H3.5Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'moonshot':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path
            d="M13.8 13.6A5.6 5.6 0 0 1 7.4 4.8a5.8 5.8 0 1 0 8.2 8.2c-.6.3-1.2.5-1.8.6Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'siliconflow':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path
            d="m10 4 6 3.4-6 3.4-6-3.4L10 4Zm-6 6.2 6 3.4 6-3.4M4 13l6 3.4 6-3.4"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'ollama':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <rect x="4" y="4.5" width="12" height="11" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="m7.2 8.5 2 1.8-2 1.8M10.8 12.1h2.4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
          <path d="M4.5 6.5h11M4.5 13.5h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle
            cx="8"
            cy="6.5"
            r="1.7"
            fill="var(--surface-base)"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <circle
            cx="12.5"
            cy="13.5"
            r="1.7"
            fill="var(--surface-base)"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      );
  }
};
