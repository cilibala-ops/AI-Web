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
    const props = (children as { props?: { children?: ReactNode; alt?: string } }).props;
    return extractText(props?.children ?? props?.alt);
  }
  return '';
}

export function MarkdownRenderer({ content }: { content: string }) {
  const used = new Map<string, number>();
  const ids = new WeakMap<object, string>();
  const nextId = (children: ReactNode, node?: object) => {
    // StrictMode can render the same heading twice.
    if (node && ids.has(node)) return ids.get(node);
    const base = slugifyHeading(extractText(children));
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    const id = count > 0 ? `${base}-${count}` : base;
    if (node) ids.set(node, id);
    return id;
  };

  return (
    <div className="markdown-body">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          h2: ({ children, node }) => <h2 id={nextId(children, node)}>{children}</h2>,
          h3: ({ children, node }) => <h3 id={nextId(children, node)}>{children}</h3>,
          table: ({ children }) => (
            <div className="markdown-table-wrap">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
