import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type MouseEvent, type FocusEvent, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { type Task } from './types'
import { useWorkflow } from './Workflow'
import { shortDate } from './DateInput'

type Preview = { id: string, x: number, y: number, pinned: boolean }
type PreviewControls = { show: (task: Task, x: number, y: number, pinned?: boolean) => void, leave: () => void, close: () => void, current: string | null, popup: string }
const PreviewContext = createContext<PreviewControls | null>(null)

export function TaskPreviews({ tasks, location, children }: { tasks: Task[], location: string, children: ReactNode }) {
  const { statusName, priorityName } = useWorkflow()
  const [preview, setPreview] = useState<Preview | null>(null)
  const panel = useRef<HTMLElement>(null)
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const popup = useId()
  const cancel = useCallback(() => clearTimeout(timeout.current), [])
  const close = useCallback(() => { cancel(); setPreview(null) }, [cancel])
  const pin = useCallback(() => { cancel(); setPreview(previous => previous ? { ...previous, pinned: true } : null) }, [cancel])
  const show = useCallback((task: Task, x: number, y: number, pinned = false) => {
    cancel()
    setPreview(previous => previous?.pinned && !pinned ? previous : { id: task.id, x, y, pinned })
  }, [cancel])
  const leave = useCallback(() => {
    cancel()
    timeout.current = setTimeout(() => setPreview(previous => previous?.pinned ? previous : null), 160)
  }, [cancel])
  const task = tasks.find(item => item.id === preview?.id)
  useEffect(() => { if (preview && !task) close() }, [preview, task, close])
  useEffect(() => { close() }, [location, close])
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && panel.current) { event.stopImmediatePropagation(); close() } }
    const outside = (event: PointerEvent) => {
      const path = event.composedPath()
      if (!path.some(item => item === panel.current || item instanceof Element && item.hasAttribute('data-task-preview'))) close()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', outside, true)
    return () => { cancel(); window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', outside, true) }
  }, [cancel, close])
  useLayoutEffect(() => {
    if (!panel.current || !preview) return
    const place = () => {
      const element = panel.current
      if (!element) return
      const viewport = window.visualViewport
      const left = viewport?.offsetLeft ?? 0
      const top = viewport?.offsetTop ?? 0
      const width = viewport?.width ?? innerWidth
      const height = viewport?.height ?? innerHeight
      const gap = parseFloat(getComputedStyle(element).fontSize) / 2
      element.style.setProperty('--preview-height', `${height - gap * 2}px`)
      element.style.setProperty('--preview-width', `${width - gap * 2}px`)
      const box = element.getBoundingClientRect()
      element.style.setProperty('--preview-x', `${Math.max(left + gap, Math.min(preview.x + gap, left + width - box.width - gap))}px`)
      element.style.setProperty('--preview-y', `${Math.max(top + gap, Math.min(preview.y + gap, top + height - box.height - gap))}px`)
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel.current)
    window.addEventListener('resize', place)
    window.visualViewport?.addEventListener('resize', place)
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place) }
  }, [preview])
  const controls = useMemo(() => ({ show, leave, close, current: preview?.id ?? null, popup }), [show, leave, close, preview?.id, popup])
  return <PreviewContext.Provider value={controls}>{children}{task && preview && createPortal(
    <aside ref={panel} id={popup} className="task-preview" role="dialog" aria-label="Task preview" aria-modal="false" data-pinned={preview.pinned} onPointerEnter={cancel} onPointerLeave={leave} onPointerDown={pin} onFocus={pin}>
      <header><h2>{task.title}</h2><button type="button" aria-label="Close preview" onClick={close}><X aria-hidden="true"/></button></header>
      <section className="preview-text">
        {task.description && <p>{task.description}</p>}
        {task.details?.trim() && <div className="preview-details markdown-preview"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>{task.details}</ReactMarkdown></div>}
      </section>
      <footer><span>Status {statusName(task.status)}</span>{task.priority && <span>Priority {priorityName(task.priority)}</span>}<span>Complexity {task.complexity}</span>{task.due_date && <span>Due <time dateTime={task.due_date}>{shortDate(task.due_date)}</time></span>}</footer>
    </aside>, document.body
  )}</PreviewContext.Provider>
}

export const useTaskPreview = () => {
  const context = useContext(PreviewContext)
  if (!context) throw new Error('Task previews require the project preview provider.')
  return context
}

export function useTaskPreviewTargets() {
  const { show, leave } = useTaskPreview()
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const origin = useRef({ x: 0, y: 0 })
  const held = useRef({ id: '', until: 0 })
  const cancelHold = () => clearTimeout(hold.current)
  useEffect(() => cancelHold, [])
  return (task: Task) => ({
    onMouseEnter: (event: MouseEvent<HTMLElement>) => show(task, event.clientX, event.clientY),
    onMouseLeave: leave,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      event.stopPropagation()
      const box = event.target.getBoundingClientRect()
      show(task, box.left, box.bottom)
    },
    onBlur: leave,
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.altKey && event.key === 'ArrowDown') {
        event.preventDefault(); event.stopPropagation()
        const box = event.currentTarget.getBoundingClientRect()
        show(task, box.left, box.bottom, true)
      }
    },
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      cancelHold()
      if (event.pointerType !== 'touch') return
      event.stopPropagation()
      const { clientX: x, clientY: y } = event
      origin.current = { x, y }
      hold.current = setTimeout(() => { held.current = { id: task.id, until: Date.now() + 1500 }; show(task, x, y, true) }, 600)
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 8) cancelHold()
    },
    onPointerUp: cancelHold,
    onPointerCancel: cancelHold,
    onContextMenuCapture: (event: MouseEvent<HTMLElement>) => {
      if (held.current.id === task.id && held.current.until > Date.now()) { event.preventDefault(); event.stopPropagation() }
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (held.current.id === task.id && held.current.until > Date.now()) {
        event.preventDefault(); event.stopPropagation(); held.current.id = ''
      }
    },
  })
}
