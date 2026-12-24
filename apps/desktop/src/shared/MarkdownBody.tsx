import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'

import './markdown.css'

export default function MarkdownBody({ text }: { text: string }) {
  return (
    <div className="markdownBody">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          // Keep links readable inside the desktop editor without navigating away.
          a: ({ children, href }) => (
            <span className="markdownLink" title={href}>
              {children}
            </span>
          ),
          img: ({ alt }) => <span className="markdownImageText">{alt ?? ''}</span>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
