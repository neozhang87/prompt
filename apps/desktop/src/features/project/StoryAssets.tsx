import {useState} from 'react'
import {Dialog} from 'radix-ui'
import {mediaUrl, type Asset, type Character, type Project} from '@studio/ipc-client'
import {useText} from '../../shared/i18n'

const kinds=['角色','场景','道具'] as const
type Kind=typeof kinds[number]
type Draft={kind:Kind;id?:string;name:string;description:string;image:string}
type Props={
  project:Project
  base:string
  busy:boolean
  onOpenRole:(id:string)=>void
  onSaveCharacter:(character:Character,file?:File)=>Promise<void>
  onSaveAsset:(asset:Asset,file?:File)=>Promise<void>
}

export function StoryAssets({project,base,busy,onOpenRole,onSaveCharacter,onSaveAsset}:Props){
  const tr=useText()
  const [kind,setKind]=useState<Kind>('角色')
  const [draft,setDraft]=useState<Draft>()
  const [file,setFile]=useState<File>()
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const images=project.assets.filter(asset=>asset.kind==='图片')
  const roles=project.characters??[]
  const assets=images.filter(asset=>asset.story_kind===kind)
  function edit(next:Draft){
    setDraft(next)
    setFile(undefined)
    setError('')
  }
  async function save(remove=false){
    if(!draft || saving || busy)return
    setSaving(true)
    setError('')
    try{
      if(draft.kind==='角色'){
        await onSaveCharacter({id:crypto.randomUUID(),name:draft.name.trim(),description:draft.description.trim(),image:draft.image},file)
      }else{
        const image=images.find(item=>item.file===draft.image)
        const asset:Asset={file:draft.image,name:draft.name.trim(),description:draft.description,kind:'图片',selected:image?.selected??false,story_kind:remove?null:draft.kind}
        await onSaveAsset(asset,file)
      }
      setDraft(undefined)
    }catch(err){setError(String(err))}
    finally{setSaving(false)}
  }
  return <section className="storyBlock storyRoles">
    <div className="storyAssetHeading">
      <strong>{tr('项目角色与资产')}</strong>
      <div className="storyAssetTabs">{kinds.map(item=><button type="button" key={item} aria-pressed={kind===item} onClick={()=>setKind(item)}>
        {tr(item)} · {item==='角色'?roles.length:images.filter(asset=>asset.story_kind===item).length}
      </button>)}</div>
      <button disabled={busy} onClick={()=>edit({kind,name:'',description:'',image:''})}>＋ {tr('上传 / 新增')}</button>
    </div>
    <div className="storyRoleList">
      {kind==='角色'?roles.map(role=><button key={role.id} disabled={busy} title={role.name} onClick={()=>onOpenRole(role.id)}>
        <img src={mediaUrl(base,role.image)} alt="" loading="lazy"/><span>{role.name}</span>
      </button>):assets.map(asset=><button key={asset.file} disabled={busy} title={asset.description||asset.name}
        onClick={()=>edit({kind,id:asset.file,name:asset.name,description:asset.description,image:asset.file})}>
        <img src={mediaUrl(base,asset.file)} alt="" loading="lazy"/><span>{asset.name}</span>
      </button>)}
      {!(kind==='角色'?roles.length:assets.length)&&<p>{tr('暂无资产')}</p>}
    </div>
    <Dialog.Root open={!!draft} onOpenChange={open=>{if(!open&&!saving)setDraft(undefined)}}>
      <Dialog.Portal>{draft&&<>
        <Dialog.Overlay className="characterOverlay"/>
        <Dialog.Content className="characterDialog storyAssetDialog" aria-describedby={undefined} onPointerDownOutside={event=>event.preventDefault()}>
          <div className="characterDialogHeading"><Dialog.Title>{tr(draft.id?'编辑':'新增')} {tr(draft.kind)}</Dialog.Title><Dialog.Close disabled={saving} aria-label={tr('关闭')}>×</Dialog.Close></div>
          <div className="characterForm">
            <label>{tr('名称')}<input disabled={saving} value={draft.name} onChange={event=>setDraft({...draft,name:event.target.value})}/></label>
            <label>{tr('描述')}<textarea disabled={saving} value={draft.description} onChange={event=>setDraft({...draft,description:event.target.value})}/></label>
            {draft.id?<img className="characterPreview" src={mediaUrl(base,draft.image)} alt=""/>:<>
              <label>{tr('选择已有图片')}<select disabled={saving} value={file?'':draft.image} onChange={event=>{setFile(undefined);setDraft({...draft,image:event.target.value})}}>
                <option value="">{tr('选择已有图片')}</option>
                {images.filter(image=>draft.kind==='角色'||!image.story_kind).map(image=><option key={image.file} value={image.file}>{image.name}</option>)}
              </select></label>
              <label>{tr('选择本地图片')}<input type="file" accept="image/*" disabled={saving} onChange={event=>{
                const selected=event.target.files?.[0]
                if(selected){setFile(selected);setDraft({...draft,image:'',name:draft.name||selected.name.replace(/\.[^.]+$/,'')})}
              }}/></label>
            </>}
            {error&&<div role="alert">{error}</div>}
          </div>
          <div className="characterActions">
            {draft.id&&<button disabled={saving||busy} onClick={()=>void save(true)}>{tr('移出分类')}</button>}
            <button disabled={saving} onClick={()=>setDraft(undefined)}>{tr('取消')}</button>
            <button className="primary" disabled={saving||busy||!draft.name.trim()||(!draft.image&&!file)||(draft.kind==='角色'&&!draft.description.trim())} onClick={()=>void save()}>{tr('保存')}</button>
          </div>
        </Dialog.Content>
      </>}</Dialog.Portal>
    </Dialog.Root>
  </section>
}
