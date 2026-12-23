import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import './markdown.css'

export default function MarkdownBody({text}:{text:string}){
  return <div className="markdownBody">
    <ReactMarkdown remarkPlugins={[remarkGfm,remarkBreaks]} components={{
      // Keep links readable inside the desktop editor without navigating away.
      a:({children,href})=><span className="markdownLink" title={href}>{children}</span>,
      img:({alt})=><span className="markdownImageText">{alt ?? ''}</span>
    }}>{text}</ReactMarkdown>
  </div>
}
