import { useEffect, useId, useRef, type ReactNode } from "react"
import { ArrowRight, LoaderCircle, SearchX, X } from "lucide-react"
import { Link } from "react-router-dom"
import type { Quota, Status } from "@/lib/api"
import { formatNumber, initials } from "@/lib/format"
import { Button } from "./ui/button"

export function Brand() {
  return <span className="brand"><img className="brand-mark" src="/tourmate-mark.webp" alt="" width={42} height={42} />TourMate</span>
}

export function Avatar({ name, tone = 0 }: { name: string; tone?: number }) {
  return <span aria-hidden="true" className={`avatar avatar-${tone % 5}`}>{initials(name)}</span>
}

const statusClass: Record<Status, string> = { "Новый": "new", "В работе": "progress", "Готово КП": "done" }

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`status status-${statusClass[status]}`}><i />{status}</span>
}

export function PageTitle({ title, summary, actions }: { title: string; summary?: string; actions?: ReactNode }) {
  return <div className="page-title"><div><h1>{title}</h1>{summary && <p>{summary}</p>}</div>{actions}</div>
}

export function Blank({ children }: { children: ReactNode }) {
  return <div className="blank"><SearchX size={25} /><p>{children}</p></div>
}

export function Loading() {
  return <div className="load-state" role="status"><LoaderCircle className="spinner" size={20} /> Загрузка…</div>
}

export function ErrorState({ retry }: { retry: () => void }) {
  return <div className="load-state" role="alert">Не удалось загрузить данные. <Button variant="outline" onClick={retry}>Повторить</Button></div>
}

export function Details({ title, subtitle, close, children, wide = false, busy = false }: {
  title: string; subtitle: string; close: () => void; children: ReactNode; wide?: boolean; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={wide ? "detail-dialog detail-wide" : "detail-dialog"} aria-labelledby={heading} onClose={close}
    onCancel={(event) => { if (busy) event.preventDefault() }}
    onClick={(event) => { if (!busy && event.target === event.currentTarget) close() }}>
    <div className="detail-inner">
      <header><div><h2 id={heading}>{title}</h2><p>{subtitle}</p></div>
        <Button size="icon" variant="ghost" aria-label="Закрыть" onClick={close} disabled={busy}><X size={20} /></Button>
      </header>
      {children}
    </div>
  </dialog>
}

export function QuotaMeter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  if (limit === null || limit === 0) {
    return <div className="quota-meter"><div className="meter-label"><span>{label}</span>
      <span>{limit === null ? "Индивидуально" : "Недоступно"}</span></div></div>
  }
  const remaining = Math.max(0, limit - used)
  return <div className="quota-meter">
    <div className="meter-label"><span>{label}</span><span><b>{formatNumber(remaining)}</b> / {formatNumber(limit)}</span></div>
    <div className="meter-track" role="progressbar" aria-label={`Остаток: ${label}`} aria-valuenow={remaining} aria-valuemax={limit}>
      <div style={{ width: `${100 * remaining / limit}%` }} />
    </div>
    <div className="meter-caption">Использовано {formatNumber(used)}</div>
  </div>
}

export function QuotaCard({ quota, link = false }: { quota: Quota; link?: boolean }) {
  return <section className="surface quota-card">
    <div className="panel-title"><h2>Личные лимиты</h2><span className="plan-tag">{quota.plan}</span></div>
    <p className="panel-subtitle">Остаток за текущий месяц</p>
    <QuotaMeter label="AI-обработки" used={quota.ai_used} limit={quota.ai_limit} />
    <QuotaMeter label="Генерации КП" used={quota.pdf_used} limit={quota.pdf_limit} />
    {link && <Link className="quota-link" to="/plans">Тарифы и лимиты <ArrowRight size={16} /></Link>}
  </section>
}
