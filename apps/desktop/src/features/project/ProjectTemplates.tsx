import { Icon } from '../../shared/Icon'
import { MarkdownEditor } from '../../shared/MarkdownEditor'
import { useText } from '../../shared/i18n'
import { settingsTemplates } from '../workflow/globalSettings'
import { templates, type TemplateId } from '../workflow/rules'

const descriptions: Record<TemplateId, { description: string; use: string; icon: Parameters<typeof Icon>[0]['name'] }> = {
  'film.epic@1': { description: '大型场景、空间纵深与史诗氛围。', use: '奇幻、战争、宏大场面', icon: 'split' },
  'film.comic@1': { description: '漫画构图、关键姿态与有限动画。', use: '漫剧、动态漫画', icon: 'magic' },
  'film.documentary@1': { description: '事实依据、真实环境及纪实影像。', use: '纪录、纪实内容', icon: 'check' },
  'blank@1': { description: '从空白工作区开始，自由组织项目内容与创作流程。', use: '自由创作、自定义项目', icon: 'folder' },
  'film.short@1': { description: '围绕一个完整事件组织故事、场景和分镜，适合独立视频创作。', use: '独立故事、创意视频', icon: 'split' },
  'film.series@1': { description: '管理跨集剧情、角色设定和镜头之间的连续性。', use: '系列剧集、连续剧情', icon: 'copy' },
  'film.animation@1': { description: '围绕角色造型、表演动作和风格一致性组织动画素材。', use: '卡通短片、动画表演', icon: 'magic' },
  'education.vocabulary@1': { description: '围绕词汇理解、场景示范、独立练习及反馈组织课程。', use: '儿童英语、情境互动', icon: 'pen' },
  'commercial@1': { description: '围绕产品特点、使用情境、品牌形象与展示节奏组织创作。', use: '产品展示、品牌宣传', icon: 'check' },
  'education.science@1': { description: '围绕知识目标、可视化解释、实验过程与结论组织内容。', use: '知识讲解、实验演示', icon: 'chip' },
  'music.video@1': { description: '围绕音乐、情绪、节奏变化和镜头编排组织视频。', use: '歌曲影像、节奏剪辑', icon: 'clock' },
}

type Props = {
  value: string
  disabled: boolean
  onChange: (value: TemplateId) => void
  settings: string
  onSettings: (value: string) => void
}

/** 新建项目模板目录，选择项与项目保存字段使用同一稳定编号。 */
export function ProjectTemplates({ value, disabled, onChange, settings, onSettings }: Props) {
  const tr = useText()

  const selected = Object.hasOwn(templates, value) ? (value as TemplateId) : 'blank@1'

  const fallback = { description: '按模板配置全局制作规范。', use: '自定义创作模板', icon: 'folder' as const }

  const templateDetail = (id: string) =>
    descriptions[id] ?? {
      ...fallback,
      description: settingsTemplates[id]?.description ?? fallback.description,
      use: settingsTemplates[id]?.use ?? fallback.use,
    }

  const detail = templateDetail(selected)

  return (
    <div className="templateChooser">
      <section className="templateCatalog" aria-label={tr('选择项目模板')}>
        <h3>{tr('项目模板')}</h3>
        <div className="templateGrid" role="group" aria-label={tr('项目模板')}>
          {(Object.keys(templates) as TemplateId[]).map(id => (
            <button key={id} type="button" className="templateCard" aria-pressed={selected === id} disabled={disabled} onClick={() => onChange(id)}>
              <span className="templateCardIcon">
                <Icon name={templateDetail(id).icon} />
              </span>
              <strong>{tr(templates[id])}</strong>
              <small>{tr(templateDetail(id).use)}</small>
            </button>
          ))}
        </div>
      </section>
      <aside className="templateDetail">
        <div className="templatePreview">
          <Icon name={detail.icon} />
        </div>
        <h3>{tr(templates[selected])}</h3>
        <p>{tr(detail.description)}</p>
        <small className="templateUse">{tr(detail.use)}</small>
        <details className="templateSettings">
          <summary>{tr('全局设定（可选）')}</summary>
          <MarkdownEditor
            aria-label={tr('中文设定')}
            disabled={disabled}
            value={settings}
            onChange={e => onSettings(e.target.value)}
            placeholder={tr('写下贯穿整个项目的角色、场景、画风、对白和声音要求…')}
          />
        </details>
      </aside>
    </div>
  )
}
