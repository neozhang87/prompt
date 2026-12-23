import {resolveSettings} from '../workflow/globalSettings'
import { useRef, useState } from 'react'
import { openProject, saveLocatedProject, importDroppedMedia, type Act, type Asset, type Character, type LocatedProject, type Project, type Section, type WorkflowRule } from '@studio/ipc-client'
import { type Book, allEntries, findCategory, initialize, mapCategory, normalizeEntryOrder, patchSection, rootAct, ROOT_ID, section, withSelection } from './tree'
import { useSaveQueue } from './useSaveQueue'

type TabState={open:string[];preview?:string}

export function useBook() {
  const {book,latest,saving,failure,flush:flushQueue,reset,enqueue}=useSaveQueue()
  const [importing,setImporting]=useState(false)
  const importTask=useRef<Promise<void>|null>(null)
  function flush(){
    return importTask.current ? importTask.current.catch(()=>{}).then(flushQueue) : flushQueue()
  }
  const [tabState,setTabState]=useState<TabState>({open:[]})
  const tabRef=useRef<TabState>({open:[]})
  // 与 state 同步提交，保证同一事件内连续切换能读到最新的页签状态。
  function commitTabs(next:TabState){tabRef.current=next;setTabState(next)}
  function syncTabs(next:Book,resetTabs=false){
    const ids=new Set(allEntries(next).map(item=>item.section.id))
    const cur=tabRef.current
    const open=(resetTabs?[]:cur.open).filter(id=>ids.has(id))
    const preview=resetTabs || !cur.preview || !ids.has(cur.preview) ? undefined : cur.preview
    if(!open.includes(next.active))open.push(next.active)
    commitTabs({open,preview})
  }
  const [categoryId,setCategoryId]=useState<string>()
  const [storyOpen,setStoryOpen]=useState(false)
  const category=book && categoryId ? (categoryId===ROOT_ID?rootAct(book):findCategory(book.acts,categoryId)) : undefined
  const [temp,setTemp]=useState(()=>section())
  const current=book ? allEntries(book).find(item=>item.section.id===book.active)?.act : undefined
  const page=current?.sections.find(s=>s.id===book?.active) ?? temp
  function open(p?:Project) {
    const next=p ? initialize(p) : undefined
    if(p?.id!==book?.id){setCategoryId(undefined);setStoryOpen(false)}
    if(next)syncTabs(next,p?.id!==book?.id)
    else commitTabs({open:[]})
    reset(next)
  }
  async function importResources(files?:File[]){
    if(files && !files.length)return
    await saveLibrary(snapshot=>files?importDroppedMedia(snapshot,files):saveLocatedProject(snapshot,true))
  }
  async function saveStoryAsset(asset:Asset,file?:File){
    await saveLibrary(async snapshot=>{
      if(file){
        const imported=await importDroppedMedia(snapshot,[file])
        if(!imported)throw Error('未能导入图片')
        const next=imported[1]
        const added=next.assets.find(item=>!snapshot.assets.some(old=>old.file===item.file))
        if(!added)throw Error('未找到导入的图片')
        try {
          return await saveLocatedProject({...next,assets:next.assets.map(item=>item.file===added.file?{...item,name:asset.name,description:asset.description,story_kind:asset.story_kind}:item)},false)
        }catch(error){
          // 导入已提交时同步最新版本，允许用户重新选择图片完善用途。
          if(latest.current===snapshot)open(next)
          throw error
        }
      }
      if(!snapshot.assets.some(item=>item.file===asset.file))throw Error('图片已不存在')
      return saveLocatedProject({...snapshot,assets:snapshot.assets.map(item=>item.file===asset.file?{...item,name:asset.name,description:asset.description,story_kind:asset.story_kind}:item)},false)
    })
  }
  async function saveCharacter(character:Character,file?:File,appearanceId?:string){
    await saveLibrary(snapshot=>{
      const characters=snapshot.characters ?? []
      const next={...snapshot,characters:characters.some(c=>c.id===character.id)
        ? characters.map(c=>c.id===character.id?character:c) : [...characters,character]}
      return file?(appearanceId?importDroppedMedia(next,[file],character.id,appearanceId):importDroppedMedia(next,[file],character.id)):saveLocatedProject(next,false)
    })
  }
  function updateCharacterText(id:string,field:'description'|'prompt_zh'|'prompt_en',value:string){
    const p=latest.current
    if(!p || importTask.current || !p.characters?.some(c=>c.id===id))return
    enqueue({...p,characters:p.characters.map(c=>c.id===id?{...c,[field]:value}:c)},'full',true)
  }
  function updateCharacterPrompt(id:string,language:'zh'|'en',prompt:string){
    updateCharacterText(id,language==='zh'?'prompt_zh':'prompt_en',prompt)
  }
  function updateCharacterDescription(id:string,description:string){
    updateCharacterText(id,'description',description)
  }
  async function removeCharacter(id:string){
    await saveLibrary(snapshot=>saveLocatedProject({...snapshot,characters:(snapshot.characters ?? []).filter(c=>c.id!==id)},false))
  }
  // 先写完队列中的编辑，再用最新版本导入素材。返回时项目已切换就丢弃旧界面结果。
  async function saveLibrary(save:(snapshot:Book)=>Promise<LocatedProject|null>){
    if(importTask.current || !latest.current)throw Error('项目操作正在进行，请稍后重试')
    const id=latest.current.id
    setImporting(true)
    const task=(async()=>{
      if(!await flushQueue())throw Error('请先完成项目保存')
      const snapshot=latest.current
      if(!snapshot || snapshot.id!==id)return
      const result=await save(snapshot)
      if(result && latest.current===snapshot)open(result[1])
    })()
    importTask.current=task
    try {await task} finally {importTask.current=null;setImporting(false)}
  }
  async function refresh(){
    if(!book || !await flush())return
    const before=latest.current
    const result=await openProject(book.id)
    if(result && latest.current===before)open(result[1])
  }
  function change(next:Book){
    next=normalizeEntryOrder(next)
    if(next.active!==latest.current?.active){
      next=withSelection(next)
      setCategoryId(undefined)
    }
    if(categoryId && categoryId!==ROOT_ID && !findCategory(next.acts,categoryId))setCategoryId(undefined)
    syncTabs(next)
    enqueue(next)
  }
  function patch(fields:Partial<Section>){
    const p=latest.current
    if(!p){setTemp(prev=>({...prev,...fields}));return}
    // 异步生成结束后仍写入发起任务的小节。
    if(p.id!==book?.id)return
    const entry=allEntries(p).find(item=>item.section.id===page.id)
    if(!entry)return
    // 编辑内容会把预览页签固定下来。
    const cur=tabRef.current
    if(cur.preview===page.id)commitTabs({open:cur.open,preview:undefined})
    const updated={...entry.section,...fields}
    const next=patchSection(p,entry.act.id,updated)
    if('name' in fields || 'id' in fields || 'references' in fields){
      change(next)
      return
    }
    enqueue(next,updated,!('result' in fields || 'partial' in fields))
  }
  function setResourceReference(file:string,selected:boolean){
    const p=latest.current
    if(!p || importTask.current || !p.assets.some(asset=>asset.file===file))return
    const entry=allEntries(p).find(item=>item.section.id===p.active)
    if(!entry)return
    const references=new Set(entry.section.references ?? [])
    if(references.has(file)===selected)return
    if(selected)references.add(file)
    else references.delete(file)
    change(withSelection(patchSection(p,entry.act.id,{...entry.section,references:[...references]})))
  }
  // 故事与分类共用编辑器。切到分类或文件时保留故事页签，只有关闭故事或切换项目才移除。
  function openCategory(id:string){
    const p=latest.current
    if(!p || (id!==ROOT_ID && !findCategory(p.acts,id)))return
    if(id===ROOT_ID)setStoryOpen(true)
    setCategoryId(id)
  }
  function patchCategory(id:string,fields:Pick<Partial<Act>,'overview'|'scene'|'node_kind'>){
    const p=latest.current
    if(!p || importTask.current)return
    if(id===ROOT_ID){const {overview,scene}=fields;enqueue({...p,...(overview!==undefined?{overview}:{}),...(scene!==undefined?{scene}:{})},'full',true);return}
    if(!findCategory(p.acts,id))return
    enqueue({...p,acts:mapCategory(p.acts,id,act=>({...act,...fields}))},'full',true)
  }
  function patchTemplate(workflow_template:string){
    const p=latest.current
    if(p && !importTask.current)enqueue({...p,workflow_template,global_settings:resolveSettings(p,workflow_template)},'full',true)
  }
  // 规则编辑与正文使用同一 revision 和自动保存队列。
  function saveWorkflowRule(rule:WorkflowRule){
    const p=latest.current
    if(!p || importTask.current)return
    const rules=p.workflow_rules ?? []
    const workflow_rules=rules.some(item=>item.id===rule.id)
      ? rules.map(item=>item.id===rule.id?rule:item) : [...rules,rule]
    enqueue({...p,workflow_rules},'full',true)
  }
  function removeWorkflowRule(id:string){
    const p=latest.current
    if(p && !importTask.current)enqueue({...p,workflow_rules:(p.workflow_rules ?? []).filter(rule=>rule.id!==id)},'full',true)
  }
  function returnToSection(){
    const open=tabRef.current.open
    if(open.length && !open.includes(latest.current?.active ?? ''))activate(open[open.length-1])
    else setCategoryId(undefined)
  }
  function closeStory(){
    setStoryOpen(false)
    if(categoryId===ROOT_ID)returnToSection()
  }
  function closeCategory(){
    if(categoryId===ROOT_ID){closeStory();return}
    if(!tabRef.current.open.length && storyOpen)setCategoryId(ROOT_ID)
    else returnToSection()
  }
  // 双击固定小节，单击新小节可替换上一次预览。
  function activate(id:string,pin=false){
    const p=latest.current
    if(!p || !allEntries(p).some(item=>item.section.id===id))return
    setCategoryId(undefined)
    const cur=tabRef.current
    let {open,preview}=cur
    if(open.includes(id)){
      if(pin && preview===id)preview=undefined
    }else if(pin){
      open=[...open,id]
    }else{
      // 预览槽位复用：有预览页签就替换它的位置，否则追加到末尾。
      if(preview && open.includes(preview))open=open.map(t=>t===preview?id:t)
      else open=[...open,id]
      preview=id
    }
    commitTabs({open,preview})
    if(p.active!==id)change({...p,active:id})
  }
  function pinTab(id:string){activate(id,true)}
  // 拖拽页签：移动到目标位置并固定（拖动即视为确定留下）。
  function moveTab(id:string,toIndex:number){
    const cur=tabRef.current
    const from=cur.open.indexOf(id)
    if(from<0)return
    const open=[...cur.open]
    open.splice(from,1)
    open.splice(Math.max(0,Math.min(toIndex,open.length)),0,id)
    const preview=cur.preview===id?undefined:cur.preview
    commitTabs({open,preview})
  }
  function closeTab(id:string){
    const cur=tabRef.current
    const index=cur.open.indexOf(id)
    const open=cur.open.filter(t=>t!==id)
    const preview=cur.preview===id?undefined:cur.preview
    commitTabs({open,preview})
    if(!category && id===book?.active){
      if(open.length)activate(open[Math.min(index,open.length-1)])
      else if(storyOpen)setCategoryId(ROOT_ID)
    }
  }
  function savedRevision(){
    if(latest.current?.id!==book?.id)throw Error('项目已切换，请重新生成')
    return latest.current?.revision
  }
  return {book,current,page,category,storyOpen,closeStory,openCategory,closeCategory,patchCategory,patchTemplate,saveWorkflowRule,removeWorkflowRule,patch,open,change,saving,failure,flush,importing,importResources,setResourceReference,saveStoryAsset,saveCharacter,removeCharacter,updateCharacterPrompt,updateCharacterDescription,
    tabs:tabState.open,preview:tabState.preview,activate,pinTab,moveTab,closeTab,refresh,savedRevision}
}
export type BookState=ReturnType<typeof useBook>


