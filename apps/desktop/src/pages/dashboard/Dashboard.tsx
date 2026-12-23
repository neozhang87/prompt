import { useText } from '../../shared/i18n'
import { useMemo, useState } from 'react'
import type { LocatedSummary } from '@studio/ipc-client'
import './dashboard.css'

const paths={
  recent:'M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
  all:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  edit:'M4 20l1-5L17 3l4 4L9 19z M14 6l4 4',
  folder:'M3 19V5h7l2 3h9v11z M3 11h18',
  add:'M4 12h16M12 4v16',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
  next:'M5 12h14m-6-6 6 6-6 6'
}
function Glyph({name}:{name:keyof typeof paths}){
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}

type Props={
  items:LocatedSummary[]
  recent:string[]
  opening:boolean
  problem:string
  onCreate:()=>void
  onOpen:(id?:string)=>void
  onTemporary:()=>void
}

export function Dashboard({items,recent,opening,problem,onCreate,onOpen,onTemporary}:Props){
  const tr=useText()
  const [all,setAll]=useState(false)
  const [query,setQuery]=useState('')
  const recentItems=useMemo(()=>{
    const byId=new Map(items.map(item=>[item[1].id,item]))
    return recent.flatMap(id=>{
      const item=byId.get(id)
      return item ? [item] : []
    })
  },[items,recent])
  const showAll=all || !recentItems.length
  const filter=query.trim().toLowerCase()
  const shown=(showAll?items:recentItems).filter(([path,p])=>
    p.name.toLowerCase().includes(filter) || path.toLowerCase().includes(filter))
  return <div className="dashboard">
    <nav aria-label={tr('项目导航')}>
      <h2>{tr('项目首页')}</h2>
      <button disabled={!recentItems.length} aria-pressed={!showAll} onClick={()=>{setAll(false);setQuery('')}}><Glyph name="recent"/>{tr('最近打开')}</button>
      <button aria-pressed={showAll} onClick={()=>{setAll(true);setQuery('')}}><Glyph name="all"/>{tr('全部项目')}<small>{items.length}</small></button>
      <button className="scratch" disabled={opening} onClick={onTemporary}><Glyph name="edit"/>{tr('临时创作')}<Glyph name="next"/></button>
    </nav>
    <div className="dashboardBody">
      <div className="dashboardInner">
        <section className="startBanner">
          <div>
            <h1>{tr('开始创作')}</h1>
            <p>{tr('用项目管理剧本、提示词和参考素材。')}</p>
            <div className="startActions">
              <button className="primary" onClick={onCreate} disabled={opening}><Glyph name="add"/>{tr('新建项目')}</button>
              <button className="outline" disabled={opening} onClick={()=>onOpen()}><Glyph name="folder"/>{tr('打开项目')}</button>
            </div>
          </div>
          <svg className="storyArt" viewBox="0 0 290 160" aria-hidden="true">
            <g transform="rotate(9 180 80)">
              <rect x="96" y="21" width="154" height="104" rx="9" fill="#a8caba"/>
              <rect x="106" y="33" width="134" height="80" rx="4" fill="#d8ebde"/>
            </g>
            <g transform="rotate(-7 135 84)">
              <rect x="49" y="25" width="167" height="113" rx="9" fill="white" stroke="#9dbfab"/>
              <rect x="59" y="35" width="147" height="76" rx="4" fill="#e5f1e8"/>
              <circle cx="169" cy="57" r="13" fill="#e9ce8f"/>
              <path d="M59 94 107 55l63 56H59" fill="#85b199"/>
              <path d="M95 111 158 73l48 28v10" fill="#39765e"/>
              <path d="M62 124h69m8 0h15" stroke="#aac8b7" strokeWidth="4" strokeLinecap="round"/>
            </g>
            <path d="M235 95q1 17 18 18-17 1-18 18-1-17-18-18 17-1 18-18M53 17q1 10 11 11-10 1-11 11-1-10-11-11 10-1 11-11" fill="#488569"/>
          </svg>
        </section>
        <div className="dashboardTools">
          <h2>{showAll?tr('全部项目'):tr('最近打开')}</h2>
          <label><Glyph name="search"/><input type="search" aria-label={tr('搜索项目')} value={query} onChange={e=>setQuery(e.target.value)} placeholder={tr('搜索名称或路径')}/></label>
        </div>
        {problem && <div role="alert">{problem}</div>}
        {opening && !items.length ? <div role="status" className="projectEmpty">{tr('正在读取项目…')}</div> :
          shown.length ? <div className="projectGrid">
            {shown.map(([path,p])=><button key={p.id} className="projectTile" aria-disabled={opening} onClick={()=>{if(!opening)onOpen(p.id)}} title={path}>
              <span className="tileName"><Glyph name="folder"/><strong>{p.name}</strong></span>
              <span className="tilePath">{path}</span>
              <small>{p.categoryCount} {tr('分类')}　{p.sectionCount} {tr('文件')}　·　{p.assetCount} {tr('项素材')}</small>
            </button>)}
          </div> : <div className="projectEmpty"><Glyph name="folder"/>{filter?tr('没有匹配的项目'):tr('还没有项目，可以新建项目或打开包含 project.json 的文件夹。')}</div>}
      </div>
    </div>
  </div>
}
