import { ChevronDown, ChevronUp, MessageSquare, MessagesSquare, Sparkles } from 'lucide-react'
import { AskMatch } from './AskMatch.jsx'
import { FanChat } from './FanChat.jsx'
import { SectionCard } from './SectionCard.jsx'
import { cn } from '../utils/format.js'

const TABS = [
  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask the Match', icon: Sparkles },
]

export function InteractionPanel({
  activeTab,
  onTabChange,
  collapsed,
  onToggleCollapsed,
  className,
}) {
  return (
    <SectionCard
      id="interaction"
      title="Match Interaction"
      icon={MessagesSquare}
      className={className}
      bodyClassName={cn('p-0', collapsed && 'hidden')}
      action={
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-controls="interaction-body"
          aria-label={collapsed ? 'Expand interaction panel' : 'Collapse interaction panel'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface-2 text-muted transition-colors hover:border-primary/50 hover:text-primary"
        >
          {collapsed ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronUp size={17} aria-hidden="true" />}
        </button>
      }
    >
      <div id="interaction-body">
        <div className="border-b border-line px-2 pt-2 sm:px-3" role="tablist" aria-label="Match interaction">
          <div className="flex gap-1">
            {TABS.map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`interaction-tab-${tab.id}`}
                  aria-selected={isActive}
                  aria-controls={`interaction-panel-${tab.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => onTabChange(tab.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                      event.preventDefault()
                      const nextTab = tab.id === 'chat' ? 'ask' : 'chat'
                      onTabChange(nextTab)
                      document.getElementById(`interaction-tab-${nextTab}`)?.focus()
                    }
                  }}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-t-lg border-b-2 px-3 py-2.5 text-[13px] font-semibold transition-colors',
                    isActive
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted hover:text-foreground',
                  )}
                >
                  <Icon size={15} aria-hidden="true" />
                  {tab.label}
                </button>
              )
            })}
          </div>
        </div>

        <div
          id="interaction-panel-chat"
          role="tabpanel"
          aria-labelledby="interaction-tab-chat"
          hidden={activeTab !== 'chat'}
          className="p-4 sm:p-5"
        >
          <FanChat visible={!collapsed && activeTab === 'chat'} />
        </div>
        <div
          id="interaction-panel-ask"
          role="tabpanel"
          aria-labelledby="interaction-tab-ask"
          hidden={activeTab !== 'ask'}
          className="p-4 sm:p-5"
        >
          <AskMatch visible={!collapsed && activeTab === 'ask'} />
        </div>
      </div>
    </SectionCard>
  )
}
