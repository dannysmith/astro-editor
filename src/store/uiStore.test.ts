import { describe, it, expect, beforeEach } from 'vitest'
import { useUIStore } from './uiStore'

describe('Right sidebar', () => {
  const sidebar = () => {
    const { rightSidebarVisible, rightSidebarTab } = useUIStore.getState()
    return { visible: rightSidebarVisible, tab: rightSidebarTab }
  }

  beforeEach(() => {
    useUIStore.setState({ rightSidebarVisible: false })
  })

  it('keeps its tab when toggled', () => {
    useUIStore.setState({ rightSidebarTab: 'copyedit' })
    useUIStore.getState().toggleRightSidebar()
    expect(sidebar()).toEqual({ visible: true, tab: 'copyedit' })
    useUIStore.getState().toggleRightSidebar()
    expect(sidebar()).toEqual({ visible: false, tab: 'copyedit' })
  })

  it("opens on a tab when that tab's toggle is used while closed", () => {
    useUIStore.getState().toggleRightSidebarTab('copyedit')
    expect(sidebar()).toEqual({ visible: true, tab: 'copyedit' })
  })

  it("switches to a tab when that tab's toggle is used while another shows", () => {
    useUIStore.setState({ rightSidebarVisible: true })
    useUIStore.getState().toggleRightSidebarTab('copyedit')
    expect(sidebar()).toEqual({ visible: true, tab: 'copyedit' })
  })

  it("closes when the showing tab's toggle is used", () => {
    useUIStore.setState({ rightSidebarVisible: true })
    useUIStore.getState().toggleRightSidebarTab('frontmatter')
    expect(sidebar()).toEqual({ visible: false, tab: 'frontmatter' })
  })

  it('never closes when a tab is shown', () => {
    useUIStore.setState({ rightSidebarVisible: true })
    useUIStore.getState().showRightSidebarTab('frontmatter')
    expect(sidebar()).toEqual({ visible: true, tab: 'frontmatter' })
  })
})
