import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowDown, ArrowLeft, ArrowUp, Check, Download, FileText, Plus, Search, X } from "lucide-react"
import { Link, useSearchParams } from "react-router-dom"
import { Blank, Details, ErrorState, Loading, PageTitle, Working } from "@/components/common"
import { Button } from "@/components/ui/button"
import { api, downloadPdf, json, proposalPdf, tourPhoto, type Profile, type Tour, type TripDetail, type Workspace } from "@/lib/api"
import { formatNumber, rubles, shortDate } from "@/lib/format"

export type GeneratedProposal = { id: string; signature: string }

function ProposalPreview({ client, profile, info, tours, comment }: {
  client: string; profile: Profile; info: TripDetail; tours: Tour[]; comment: string
}) {
  const { fields } = info
  const route = [fields.destination, ...fields.alternative_destinations ?? []].filter(Boolean).join(" или ")
  const nights = fields.duration_max && fields.duration_max !== fields.duration ? `${fields.duration}–${fields.duration_max}` : fields.duration
  const displayDate = (value: string | null) => value ? value.split("-").reverse().join(".") : "Уточняется"
  const dates = fields.date_from || fields.date_to ? `${displayDate(fields.date_from)} — ${displayDate(fields.date_to)}` : "Уточняются"
  const party = [fields.adults === null ? "Состав уточняется" : `Взрослых: ${fields.adults}`]
  if (fields.children !== null) party.push(`детей: ${fields.children.length}`)
  const budgetValues = [fields.budget_min, fields.budget_max].filter((value): value is number => value !== null).map(formatNumber)
  const budgetPrefix = budgetValues.length === 1 ? (fields.budget_min === null ? "до " : "от ") : ""
  const budgetCurrency = fields.currency === "RUB" ? " ₽" : fields.currency ? ` ${fields.currency}` : ""
  const budget = budgetValues.length ? budgetPrefix + budgetValues.join(" — ") + budgetCurrency : ""
  const summary = [
    ["Направление", route || "Уточняется"],
    ["Город вылета", fields.departure_city || "Уточняется"],
    ["Даты", dates],
    ["Туристы", party.join(", ")],
    ["Питание", fields.meal_type || "Уточняется"],
    ["Продолжительность", nights ? `${nights} ноч.` : "Уточняется"],
    ...(budget ? [["Бюджет", budget]] : []),
    ...(fields.hotel_preferences ? [["Отель", fields.hotel_preferences]] : []),
  ]
  return <article className="proposal-paper" aria-label="Макет предложения">
    <header><span className="paper-brand"><img src="/tourmate-mark.webp" alt="TourMate" />{profile.agency.name}</span><h2>{route ? `Предложение · ${route}` : "Предложение о поездке"}</h2><p>{client}, вот ваша подборка туров.</p></header>
    <dl className="paper-summary">
      {summary.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <div className="paper-content">
      <h3>Варианты отдыха</h3>
      {tours.length ? tours.map((tour) => <div className="paper-tour" key={tour.id}>
        <img src={tourPhoto(tour)} alt="" />
        <div><strong>{tour.hotel} · {tour.stars}★</strong><small>{tour.resort} · {tour.nights} ноч. · {tour.meal}</small>
          <small>{displayDate(tour.date_from)} — {displayDate(tour.date_to)}</small>
          <p>{tour.description}</p>
          {!!tour.matched_preferences?.length && <small>По вашим пожеланиям · {tour.matched_preferences.join(", ")}</small>}
          <b>{rubles(tour.price)}</b></div>
      </div>) : <p className="form-hint">Добавьте тур, чтобы увидеть его в предложении.</p>}
      {comment.trim() && <div className="paper-comment"><h3>Комментарий менеджера</h3><p>{comment}</p></div>}
      <footer><strong>{profile.name}</strong><span>{profile.email}{profile.agency.phone && ` · ${profile.agency.phone}`}</span>
        <small>Демонстрационные туры, цены и иллюстрации.</small></footer>
    </div>
  </article>
}

type EditorProps = {
  info: TripDetail; profile: Profile; catalog: Tour[]; selected: number[]; update: (ids: number[]) => void
  comment: string; writeComment: (value: string) => void; generated?: GeneratedProposal
  remember: (value: GeneratedProposal) => void; addTours: () => void
}

export function ProposalEditor({ info, profile, catalog, selected, update, comment, writeComment, generated, remember, addTours }: EditorProps) {
  const cache = useQueryClient()
  const tours = selected.flatMap((id) => catalog.find((tour) => tour.id === id) ?? [])
  const signature = JSON.stringify([selected, comment.trim(), info.revision])
  const ready = generated?.signature === signature ? generated : undefined
  const [checked, setChecked] = useState("")
  const reviewKey = JSON.stringify([selected, info.revision])
  const verified = !info.manual_checks.length || checked === reviewKey
  const attempt = useRef<{ signature: string; key: string } | null>(null)
  const create = useMutation({
    mutationFn: () => {
      if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() }
      return api<{ id: string }>(`/requests/${info.id}/proposals`, {
        ...json("POST", { tour_ids: selected, comment: comment.trim(), revision: info.revision,
          checked_restrictions: verified ? info.manual_checks : [] }),
        headers: { "Idempotency-Key": attempt.current.key },
      })
    },
    onSuccess: ({ id }) => { remember({ id, signature }); void cache.invalidateQueries({ queryKey: ["workspace"] }) },
  })
  const download = useMutation({ mutationFn: downloadPdf })
  const busy = create.isPending || download.isPending

  function move(index: number, offset: number) {
    const next = index + offset
    if (next < 0 || next >= selected.length) return
    const order = selected.slice()
    const previous = order[index]
    order[index] = order[next]
    order[next] = previous
    update(order)
  }

  return <div className="proposal-layout">
    <section className="surface proposal-tools">
      <div className="section-title"><h2>Подборка туров</h2><Button size="small" variant="outline" disabled={busy}
        onClick={addTours}><Plus size={16} />Добавить тур</Button></div>
      {tours.length ? <div className="editor-items">
        {tours.map((tour, index) => <div key={tour.id} className="editor-item">
          <img src={tourPhoto(tour)} alt="" />
          <div className="row-copy"><b>{tour.hotel}</b><span>{tour.resort} · {rubles(tour.price)}</span></div>
          <div className="reorder-tools">
            <Button size="icon" variant="ghost" aria-label={`Поднять ${tour.hotel}`} onClick={() => move(index, -1)} disabled={busy || index === 0}><ArrowUp size={16} /></Button>
            <Button size="icon" variant="ghost" aria-label={`Опустить ${tour.hotel}`} onClick={() => move(index, 1)} disabled={busy || index === tours.length - 1}><ArrowDown size={16} /></Button>
            <Button size="icon" variant="ghost" aria-label={`Удалить ${tour.hotel}`} onClick={() => update(selected.filter((id) => id !== tour.id))} disabled={busy}><X size={17} /></Button>
          </div>
        </div>)}
      </div> : <Blank title="Подборка пуста">Добавьте один или несколько вариантов.</Blank>}
      {!ready && info.manual_checks.length > 0 && <section className="manual-checks">
        <h3>Проверка перед выпуском КП</h3>
        <ul>{info.manual_checks.map(item => <li key={item}>{item}</li>)}</ul>
        <label><input type="checkbox" checked={verified} disabled={busy || !tours.length}
          onChange={event => setChecked(event.target.checked ? reviewKey : "")} />
          Я проверил эти условия для всех выбранных туров</label>
      </section>}
      <div className="editor-comment">
        <label className="field">Комментарий для клиента<textarea rows={4} maxLength={1600} value={comment} disabled={busy}
          onChange={(event) => writeComment(event.target.value)} placeholder="Подскажите, чем отличаются варианты или какой подойдёт лучше" /></label>
      </div>
      {create.isPending && <div className="editor-feedback"><Working>Формируем предложение…</Working></div>}
      {(create.error || download.error) && <p className="form-error editor-feedback" role="alert">{create.error?.message ?? download.error?.message}</p>}
      {ready && <p className="success-note editor-feedback" role="status"><Check size={16} />Предложение сохранено.</p>}
      <div className="editor-actions">
        {ready && <Link className="text-link" to={`/proposals?open=${ready.id}`}>Открыть в истории</Link>}
        <Button disabled={busy || !tours.length || (!ready && !verified)}
          onClick={() => { if (ready) download.mutate(ready.id); else create.mutate() }}>
          {ready ? <Download size={17} /> : <FileText size={17} />}
          {create.isPending ? "Формируем…" : ready ? "Скачать PDF" : "Сформировать КП"}
        </Button>
      </div>
    </section>
    <section className="document-preview"><h2>Предпросмотр</h2>
      <ProposalPreview client={info.client} profile={profile} info={info} tours={tours} comment={comment} /></section>
  </div>
}

function SavedDocument({ id }: { id: string }) {
  const query = useQuery({ queryKey: ["pdf", id], queryFn: () => proposalPdf(id) })
  const [url, setUrl] = useState("")
  useEffect(() => {
    if (!query.data) return
    const next = URL.createObjectURL(query.data)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [query.data])
  const download = useMutation({ mutationFn: downloadPdf })

  return <>
    {query.isPending ? <Loading label="Загружаем PDF" /> : query.isError
      ? <ErrorState retry={() => void query.refetch()} message="Не удалось загрузить документ." />
      : url && <object className="saved-pdf" data={url} type="application/pdf" aria-label="Сохранённое коммерческое предложение">
        <p>Откройте скачанный PDF, чтобы посмотреть предложение.</p>
      </object>}
    {download.error && <p className="form-error" role="alert">{download.error.message}</p>}
    <div className="form-actions"><Button disabled={download.isPending} onClick={() => download.mutate(id)}><Download size={16} />Скачать PDF</Button></div>
  </>
}

export function Proposals({ data }: { data: Workspace }) {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState("")
  const open = data.proposals.find((item) => String(item.id) === params.get("open"))
  const visible = data.proposals.filter((item) => `${item.title} ${item.client}`.toLowerCase().includes(query.trim().toLowerCase()))

  return <>
    <PageTitle title="Коммерческие предложения" summary="Готовые подборки для клиентов."
      actions={<Button variant="outline" asChild><Link to="/requests"><ArrowLeft size={16} />К заявкам</Link></Button>} />
    <section className="surface directory">
      <div className="directory-controls"><label className="control search-control"><Search size={16} />
        <input type="search" aria-label="Поиск по предложениям" placeholder="Клиент или название" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label></div>
      {visible.length ? <table className="responsive-table">
        <thead><tr><th>Предложение</th><th>Клиент</th><th>Стоимость</th><th className="desktop-cell">Дата</th></tr></thead>
        <tbody>{visible.map((item) => <tr key={item.id}>
          <td className="table-main"><Link className="table-client" to={`?open=${item.id}`} replace>
            <span className="compact-icon tone-blue"><FileText size={17} /></span><b>{item.title}</b></Link></td>
          <td data-label="Клиент">{item.client}</td><td data-label="Стоимость">{item.downloadable ? "от " : ""}{rubles(item.price)}</td>
          <td className="desktop-cell">{shortDate(item.date)}</td>
        </tr>)}</tbody>
      </table> : <Blank title={query ? "Предложения не найдены" : "Готовых предложений пока нет"}>
        {query ? "Попробуйте другой запрос." : "Сформируйте подборку на этапе подбора туров."}</Blank>}
    </section>
    {open && <Details title={open.title} subtitle={`${open.client} · ${shortDate(open.date)}`}
      close={() => setParams({}, { replace: true })} wide>
      <SavedDocument key={open.id} id={open.id} />
    </Details>}
  </>
}
