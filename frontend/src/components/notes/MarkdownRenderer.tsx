import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { slugifyHeading } from '../../lib/api';

function extractText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(extractText).join('');
  }
  if (children && typeof children === 'object' && 'props' in children) {
    const props = (children as { props?: { children?: ReactNode } }).props;
    return extractText(props?.children);
  }
  return '';
}

export function MarkdownRenderer({ content }: { content: string }) {
  const used: Record<string, number> = {};
  const nextId = (children: ReactNode) => {
    const base = slugifyHeading(extractText(children));
    const count = used[base] || 0;
    used[base] = count + 1;
    return count > 0 ? `${base}-${count}` : base;
  };

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h2: ({ children }) => <h2 id={nextId(children)}>{children}</h2>,
          h3: ({ children }) => <h3 id={nextId(children)}>{children}</h3>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
