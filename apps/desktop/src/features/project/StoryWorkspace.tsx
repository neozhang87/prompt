import {resolveSettings} from '../workflow/globalSettings'
import {useState} from 'react'
import {type Asset, type Character, type Act, type Project} from '@studio/ipc-client'
import {useText} from '../../shared/i18n'
import {MarkdownEditor} from '../../shared/MarkdownEditor'
import {TemplateSelect, WorkflowRules} from '../workflow/WorkflowControls'
import {appendInputTemplate, activeRules, type Issue} from '../workflow/rules'
import {StoryAssets} from './StoryAssets'
import {Divider} from '../../shared/layouts/Divider'
import './story.css'

const tabs = {overview:'故事概览', scene:'故事大纲', checks:'规则与检查'}
type Props = {
  project: Project
  base: string
  onOpenRole: (id:string)=>void
  onSaveCharacter: (character:Character,file?:File)=>Promise<void>
  onSaveAsset: (asset:Asset,file?:File)=>Promise<void>
  category: Act
  busy: boolean
  issues: Issue[]
  onTemplate: (value:string)=>void
  onSettings: ()=>void
  onChange: (id:string, fields:Partial<Pick<Act,'overview'|'scene'>>)=>void
}

// 切换视图仅改变显示区域，沿用故事根节点的两个原始文档和保存流程。
export function StoryWorkspace({project, category, busy, issues, onTemplate, onSettings, onChange, base, onOpenRole, onSaveCharacter, onSaveAsset}:Props) {
  const tr = useText()
  const [tab, select] = useState<keyof typeof tabs>('overview')
  const field = tab==='scene' ? 'scene' : 'overview'
  const value = category[field] ?? ''
  const rules = activeRules(project,'story',[],field)
  const update = (text:string)=>onChange(category.id,{[field]:text})
  const title = tr(field==='overview'?'故事简介与创作目标':'故事大纲')
  const settings=resolveSettings(project)
  const readSetting=(key:string)=> {
    const value=settings[key]?.value?.trim()
    return value&&!['自动','未设置','未限制'].includes(value)?value:''
  }
  const specTags=[readSetting('video.aspectRatio'), readSetting('camera.cameraSupport'),readSetting('art.medium'),
    readSetting('video.episodeDuration')?tr('正片')+' '+readSetting('video.episodeDuration')+'s':'',
    ...readSetting('business.tags').split(/[,，、]/).map(tag=>tag.trim())].filter(Boolean)
  const checks = <section className="storyBlock">
    <h3>{tr('当前阶段检查')}</h3>
    {issues.length ? issues.map(issue=><p key={issue.id} data-level={issue.severity}>{tr(issue.message)} {issue.detail}</p>) :
      <p>{tr('当前轻量检查未发现问题')}</p>}
  </section>
  return <div className="storyRoot">
    <div className="storyBar">
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key=>
        <button key={key} aria-pressed={key===tab} onClick={()=>select(key)}>{tr(tabs[key])}</button>)}
      <TemplateSelect value={project.workflow_template} disabled={busy} onChange={onTemplate}/>
    </div>
    <div className="workspace storyBody" data-view={tab}>
      {tab==='checks' ? <section className="storyInfo">
        {checks}
        {(['overview','scene'] as const).map(key=>{
          const list=activeRules(project,'story',[],key)
          return <section key={key} className="storyBlock">
            <h3>{tr(tabs[key])} · {tr('适用创作规则')}</h3>
            {!list.length && <p>{tr('暂无适用的自定义规则')}</p>}
            {list.map(rule=><div key={rule.id}><strong>{rule.name}</strong><p>{rule.instructions || rule.input_template}</p></div>)}
          </section>
        })}
      </section> : <section className="left">
        <section className="editor card sourceCard">
          <div className="row panelHeading">
            <h2>{title}</h2>
            <WorkflowRules key={field} issues={issues.filter(issue=>issue.id!==(field==='overview'?'INPUT.02':'INPUT.01'))} rules={rules} project={project} field={title} value={value} onApply={busy?undefined:update}
              onInsert={busy?undefined:text=>update(appendInputTemplate(value,text))}/>
          </div>
          <MarkdownEditor key={field} value={value} aria-label={title} disabled={busy}
            onChange={event=>update(event.target.value)}
            placeholder={tr(field==='overview'?'写下故事主题、目标受众和创作目标…':'填写整体规划、剧情结构或逐章大纲…')}/>
        </section>
        {tab==='overview' && <StoryAssets project={project} base={base} busy={busy} onOpenRole={onOpenRole} onSaveCharacter={onSaveCharacter} onSaveAsset={onSaveAsset}/>}
      </section>}
      {tab==='overview' && <Divider name="storyMain"/>}
      {tab==='overview' && <section className="storyInfo">
        <section className="storyBlock">
          <h3>{tr('全局设定')}<button disabled={busy} onClick={onSettings}>{tr('编辑')}</button></h3>
          <strong>{project.name}</strong>
          <div className="storySpecTags">{Array.from(new Set(specTags)).map(tag=><span key={tag}>{tag}</span>)}</div>
          <div className="storySpecField"><small>{tr('画面与美术风格')}</small><p>{readSetting('art.styleAnchor')||tr('未设置画面与美术风格')}</p></div>
          <div className="storySpecField storySpecAvoid"><small>{tr('禁止出现的内容')}</small><p>{readSetting('business.prohibitions')||tr('未设置禁止内容')}</p></div>
        </section>
        {checks}

      </section>}
    </div>
  </div>
}





