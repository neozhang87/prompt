import { DropdownMenu as Menu } from 'radix-ui'
import { useTranslation } from 'react-i18next'

import './styles/language.css'

export function LanguageMenu() {
  const { i18n, t } = useTranslation()

  return (
    <Menu.Root>
      <Menu.Trigger className="localeTrigger" aria-label={t('界面语言')} title={t('界面语言')}>
        {i18n.language === 'en' ? 'EN' : '中文'} ▾
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="localeMenu" align="end" sideOffset={4} onMouseDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
          <Menu.RadioGroup value={i18n.language} onValueChange={value => void i18n.changeLanguage(value)}>
            <Menu.RadioItem value="zh" lang="zh-CN">
              简体中文<Menu.ItemIndicator>✓</Menu.ItemIndicator>
            </Menu.RadioItem>
            <Menu.RadioItem value="en" lang="en">
              English<Menu.ItemIndicator>✓</Menu.ItemIndicator>
            </Menu.RadioItem>
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
