import { useEffect, useId, useRef, type ReactNode } from "react"
import { ArrowRight, LoaderCircle, SearchX, X } from "lucide-react"
import { Link } from "react-router-dom"
import type { Status } from "@/lib/api"
import { formatNumber, initials } from "@/lib/format"
import { Button } from "./ui/button"

export function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="brand"><img className="brand-mark" src="/tourmate-mark.webp" alt="" width={36} height={36} />
    {!compact && <span>TourMate</span>}</span>
}

export function Avatar({ name, tone = 0 }: { name: string; tone?: number }) {
  return <span aria-hidden="true" className={`avatar avatar-${tone % 4}`}>{initials(name)}</span>
}

export function StatusBadge({ status }: { status: Status }) {
  const tones: Record<Status, string> = {
    "Новый диалог": "new", "На проверке": "progress", "Требуется уточнение": "progress", "Готова к подбору": "new",
    "Туры подобраны": "new", "КП сформировано": "done", "Закрыто": "closed",
  }
  return <span className={`status status-${tones[status]}`}>{status}</span>
}

export function PageTitle({ title, summary, actions, back }: {
  title: ReactNode; summary?: string; actions?: ReactNode; back?: ReactNode
}) {
  return <div className="page-title"><div className="page-intro">{back}<h1>{title}</h1>
    {summary && <p>{summary}</p>}</div>{actions && <div className="page-actions">{actions}</div>}</div>
}

export function Blank({ children, title }: { children?: ReactNode; title?: string }) {
  return <div className="blank"><span className="blank-icon"><SearchX size={21} /></span>
    {title && <strong>{title}</strong>}{children && <div>{children}</div>}</div>
}

export function Loading({ label = "Загружаем данные" }: { label?: string }) {
  return <div className="loading-skeleton" role="status" aria-label={label}>
    <span className="skeleton-line skeleton-heading" /><span className="skeleton-line" />
    <span className="skeleton-line" /><span className="skeleton-line" /></div>
}

export function Working({ children }: { children: ReactNode }) {
  return <span className="working" role="status"><LoaderCircle className="spinner" size={16} />{children}</span>
}

export function ErrorState({ retry, message = "Не удалось загрузить данные." }: { retry: () => void; message?: string }) {
  return <div className="feedback feedback-error" role="alert"><span>{message}</span>
    <Button size="small" variant="outline" onClick={retry}>Повторить</Button></div>
}

export function Details({ title, subtitle, close, children, wide = false, busy = false }: {
  title: string; subtitle?: string; close: () => void; children: ReactNode; wide?: boolean; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={wide ? "detail-dialog detail-wide" : "detail-dialog"} aria-labelledby={heading}
    onCancel={(event) => { event.preventDefault(); if (!busy) close() }}
    onClick={(event) => { if (!busy && event.target === event.currentTarget) close() }}>
    <header className="dialog-header"><div><h2 id={heading}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      <Button size="icon" variant="ghost" aria-label="Закрыть" onClick={close} disabled={busy}><X size={20} /></Button>
    </header>
    <div className="dialog-body">{children}</div>
  </dialog>
}

export function QuotaMeter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const remaining = Math.max(0, (limit ?? 0) - used)
  return <div className="quota-meter">
    <div className="meter-label"><span>{label}</span><b>{limit === null ? "Индивидуально" : limit === 0
      ? "Недоступно" : `${formatNumber(remaining)} из ${formatNumber(limit)}`}</b></div>
    {limit !== null && limit > 0 && <div className="meter-track" role="progressbar" aria-label={`Остаток: ${label}`}
      aria-valuenow={remaining} aria-valuemax={limit}><div style={{ width: `${100 * remaining / limit}%` }} /></div>}
  </div>
}

export function SectionTitle({ title, to, link }: { title: string; to?: string; link?: string }) {
  return <div className="section-title"><h2>{title}</h2>{to && link && <Link className="text-link" to={to}>{link}<ArrowRight size={15} /></Link>}</div>
}
