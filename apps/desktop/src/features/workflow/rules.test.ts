import { describe, expect, it } from 'vitest'

import type { Act, Project, Section, WorkflowRule } from '@studio/ipc-client'

import { ancestors, inspectDraft, nodeKind, matchingRules, categoryAncestors, appendInputTemplate } from './rules'

const page: Section = {
  id: 'clip',
  name: 'L1',
  scene: '',
  prompt: '',
  references: [],
  source: 'scene',
  profile: 'h3',
  seconds: '8',
  expand: false,
  result: null,
  partial: null,
}

const parent: Act = { id: 'story', name: 'cat', node_kind: 'story', sections: [page] }

const project: Project = {
  id: 'p',
  revision: 1,
  name: 'Demo',
  zh: '',
  en: '',
  assets: [{ file: 'unused.png', name: 'unused', kind: '图片', description: '', selected: false }],
  acts: [{ id: 'unit', name: 'Unit', node_kind: 'unit', sections: [], children: [parent] }],
}

describe('workflow draft checks', () => {
  it('resolves nested ancestors and uses explicit semantic node types', () => {
    expect(ancestors(project, page.id).map(item => item.id)).toEqual(['unit', 'story'])

    expect(nodeKind({ id: 'old', name: '第1章', sections: [] })).toBe('group')
  })

  it('only enables educational reminders for the education template', () => {
    expect(inspectDraft('clip', 'goal', 'scene', 'film.short@1', project, page)).toEqual([])

    expect(inspectDraft('clip', 'goal', 'scene', 'education.vocabulary@1', project, page).map(issue => issue.id)).toEqual(['EDU.WAIT'])
  })

  it('checks selected references without pulling in unused media', () => {
    expect(inspectDraft('clip', 'goal', 'scene', undefined, project, { ...page, references: ['unused.png', 'missing.png'] }).map(issue => issue.id)).toEqual([
      'REF.02',
      'REF.01',
    ])
  })
})

describe('custom workflow rule resolution', () => {
  const base: WorkflowRule = {
    id: 'rule',
    name: 'Keep dialogue',
    scope: 'story',
    field: 'scene',
    enabled: true,
    inherit: true,
    instructions: 'Preserve dialogue',
  }

  const configured: Project = {
    ...project,
    workflow_rules: [
      base,
      { ...base, id: 'disabled', enabled: false },
      { ...base, id: 'local', inherit: false },
      { ...base, id: 'global', scope: 'project', field: 'all' },
    ],
  }

  it('matches field and scope, with enabled ancestor rules only', () => {
    expect(matchingRules(configured, 'clip', ['story', 'unit'], 'scene').map(rule => rule.id)).toEqual(['rule', 'global'])

    expect(matchingRules(configured, 'clip', ['story', 'unit'], 'prompt').map(rule => rule.id)).toEqual(['global'])

    expect(matchingRules(configured, 'story', [], 'scene').map(rule => rule.id)).toEqual(['rule', 'local', 'global'])

    expect(matchingRules(configured, 'character', [], 'description').map(rule => rule.id)).toEqual(['global'])

    expect(categoryAncestors(configured, 'story').map(item => item.id)).toEqual(['unit'])
  })
})

it('appends a chosen input template without changing existing text', () => {
  expect(appendInputTemplate('原文\r\n', '## 概要')).toBe('原文\r\n\r\n## 概要')

  expect(appendInputTemplate('', '## 概要')).toBe('## 概要')

  expect(appendInputTemplate('原文', '')).toBe('原文')
})
