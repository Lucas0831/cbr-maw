import type React from 'react';

/**
 * 极简 Markdown 渲染器。
 *
 * 不引入第三方库：桌面端 CSP 禁止内联脚本，任何 `dangerouslySetInnerHTML`
 * 都会把模型输出直接变成注入面。这里全部输出 React 节点，天然转义。
 * 只支持回答里真正会用到的语法：标题、列表、引用、代码块、行内代码与加粗。
 */

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // 先按行内代码切分，再在普通片段里处理 **加粗**。
  const codeParts = text.split(/(`[^`]+`)/g);
  codeParts.forEach((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      nodes.push(
        <code
          key={`c${i}`}
          className="rounded bg-[var(--surface-elevated)] px-1 py-0.5 font-mono-code text-[0.92em] text-[var(--text-primary)]"
        >
          {part.slice(1, -1)}
        </code>,
      );
      return;
    }
    const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
    boldParts.forEach((chunk, j) => {
      if (chunk.startsWith('**') && chunk.endsWith('**') && chunk.length > 4) {
        nodes.push(
          <strong key={`b${i}_${j}`} className="font-semibold text-[var(--text-primary)]">
            {chunk.slice(2, -2)}
          </strong>,
        );
      } else if (chunk) {
        nodes.push(<span key={`t${i}_${j}`}>{chunk}</span>);
      }
    });
  });
  return nodes;
}

interface Block {
  type: 'paragraph' | 'heading' | 'list' | 'quote' | 'code';
  level?: number;
  ordered?: boolean;
  items?: string[];
  text?: string;
  lang?: string;
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      i += 1;
      const body: string[] = [];
      while (i < lines.length && !lines[i].startsWith('```')) {
        body.push(lines[i]);
        i += 1;
      }
      i += 1; // 跳过结束围栏
      blocks.push({ type: 'code', text: body.join('\n'), lang });
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      i += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        body.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', text: body.join(' ') });
      continue;
    }
    const listMatch = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line);
    if (listMatch) {
      const ordered = /\d/.test(listMatch[2]);
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (!m || /\d/.test(m[2]) !== ordered) break;
        items.push(m[3]);
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const body: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>\s?|```)/.test(lines[i]) && !/^(\s*)([-*+]|\d+\.)\s+/.test(lines[i])) {
      body.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: body.join(' ') });
  }
  return blocks;
}

export const Markdown: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const blocks = parseBlocks(text);
  return (
    <div className={`space-y-2 text-pretty text-dense leading-relaxed text-[var(--text-secondary)] ${className ?? ''}`}>
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          const size = block.level === 1 ? 'text-subtitle' : block.level === 2 ? 'text-body' : 'text-dense';
          return (
            <div key={idx} className={`${size} font-semibold text-[var(--text-primary)]`}>
              {renderInline(block.text ?? '')}
            </div>
          );
        }
        if (block.type === 'code') {
          return (
            <pre
              key={idx}
              className="overflow-x-auto rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5 text-meta leading-relaxed text-[var(--text-primary)]"
            >
              <code className="font-mono-code">{block.text}</code>
            </pre>
          );
        }
        if (block.type === 'quote') {
          return (
            <blockquote
              key={idx}
              className="border-l-2 border-[var(--border-strong)] pl-2.5 text-[var(--text-tertiary)]"
            >
              {renderInline(block.text ?? '')}
            </blockquote>
          );
        }
        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={idx}
              className={`space-y-1 pl-4 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
            >
              {(block.items ?? []).map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ListTag>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInline(block.text ?? '')}
          </p>
        );
      })}
    </div>
  );
};
