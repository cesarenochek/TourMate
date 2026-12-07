import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, ClipboardList, FileText, MapPin, MessageSquare, Plus, Search, Sparkles } from "lucide-react"
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom"
import { Avatar, Blank, ErrorState, Loading, PageTitle, StatusBadge } from "@/components/common"
import { Button } from "@/components/ui/button"
import { api, json, type Profile, type TravelRequest, type TripDetail, type TripFields, type Workspace } from "@/lib/api"
import { formatNumber, rubles, shortDate } from "@/lib/format"
import { ImportDialog } from "./conversations"
import { ProposalEditor, type GeneratedProposal } from "./proposals"
import { TourSearch } from "./tours"

const labels: Record<keyof TripFields, string> = {
  destination: "Направление", departure_city: "Город вылета", date_from: "Дата начала",
  date_to: "Дата окончания", duration: "Ночей", adults: "Взрослых", children: "Возраст детей",
  budget_min: "Бюджет от", budget_max: "Бюджет до", currency: "Валюта", meal_type: "Питание",
  hotel_preferences: "Пожелания к отелю", vacation_type: "Тип отдыха", additional_preferences: "Другие пожелания",
}

const currencies = ["RUB", "USD", "EUR", "AED", "TRY", "THB", "CNY", "KZT", "GEL", "VND", "EGP"]
type TextField = "destination" | "departure_city" | "meal_type" | "vacation_type"
type NumericField = "duration" | "adults" | "budget_min" | "budget_max"
type Phase = "details" | "tours" | "proposal"

function displayBudget(item: TravelRequest) {
  if (item.budget === null) return "Уточняется"
  if (item.currency === "RUB" || item.currency === undefined) return rubles(item.budget)
  return `${formatNumber(item.budget)}${item.currency ? ` ${item.currency}` : ""}`
}

export function Requests({ data, profile }: { data: Workspace; profile: Profile }) {
  const [query, setQuery] = useState("")
  const [params, setParams] = useSearchParams()
  const [importing, setImporting] = useState(false)
  const open = params.get("open")
  const statuses: Record<string, string> = {
    review: "review", "Черновик": "review", active: "active", "В работе": "active", complete: "complete", "Готово КП": "complete",
  }
  const filter = statuses[params.get("status") ?? ""] ?? ""
  if (open) return <Navigate to={`/requests/${encodeURIComponent(open)}`} replace />
  const visible = data.requests.filter((item) => (!filter || (filter === "review"
    ? item.confirmed === false : filter === "active" ? item.status === "В работе" : item.status === "Готово КП"))
    && `${item.client} ${item.destination} ${item.owner}`.toLowerCase().includes(query.trim().toLowerCase()))

  return <>
    <PageTitle title="Заявки" summary="Черновики из переписок и подтверждённые заявки клиентов."
      actions={<><Button variant="outline" asChild><Link to="/tours">Каталог туров</Link></Button>
        <Button onClick={() => setImporting(true)}><Plus size={18} />Новый диалог</Button></>} />
    <section className="surface directory">
      <div className="directory-controls">
        <label className="control search-control"><Search size={16} /><input type="search" aria-label="Поиск по заявкам"
          placeholder="Клиент или направление" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <select className="control" aria-label="Статус заявки" value={filter}
          onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">Все статусы</option><option value="review">На проверку</option>
          <option value="active">В работе</option><option value="complete">Готово КП</option>
        </select>
      </div>
      {visible.length ? <table className="responsive-table">
        <thead><tr><th>Клиент</th><th>Направление</th><th>Бюджет</th>{profile.role === "admin" && <th className="desktop-cell">Менеджер</th>}<th>Статус</th><th className="desktop-cell">Дата</th></tr></thead>
        <tbody>{visible.map((item, index) => <tr key={item.id}>
          <td className="table-main"><Link className="table-client" to={`/requests/${item.id}`}><Avatar name={item.client} tone={index} /><b>{item.client}</b></Link></td>
          <td data-label="Направление">{item.destination}</td><td data-label="Бюджет">{displayBudget(item)}</td>
          {profile.role === "admin" && <td className="desktop-cell">{item.owner}</td>}
          <td className="table-status"><StatusBadge status={item.status} draft={item.confirmed === false} /></td>
          <td className="desktop-cell">{shortDate(item.date)}</td>
        </tr>)}</tbody>
      </table> : <Blank title={query || filter ? "Заявки не найдены" : "Заявок пока нет"}>{query || filter
        ? "Измените запрос или сбросьте фильтр." : "Проанализируйте переписку, чтобы добавить первую карточку."}</Blank>}
    </section>
    {importing && <ImportDialog close={() => setImporting(false)} provider={data.ai_provider} />}
  </>
}

function RequestBack() {
  return <Link className="text-link back-link" to="/requests"><ArrowLeft size={16} />К заявкам</Link>
}

function FixtureRequest({ item }: { item: TravelRequest }) {
  return <>
    <PageTitle title={item.client} back={<RequestBack />} summary="Демонстрационная заявка"
      actions={<Button asChild><Link to={`/conversations?open=${item.conversation_id}`}>Открыть диалог<ArrowRight size={16} /></Link></Button>} />
    <section className="surface panel">
      <dl className="record-fields">
        <div><dt>Направление</dt><dd>{item.destination}</dd></div><div><dt>Вылет</dt><dd>{item.departure}</dd></div>
        <div><dt>Туристы</dt><dd>{item.adults} взр. · {item.children} дет.</dd></div><div><dt>Бюджет</dt><dd>{displayBudget(item)}</dd></div>
      </dl>
    </section>
  </>
}

function TripFieldsForm({ info, toursAvailable, saved }: { info: TripDetail; toursAvailable: boolean; saved: () => Promise<void> }) {
  const [fields, setFields] = useState(info.fields)
  const [children, setChildren] = useState(info.fields.children?.length === 0 ? "нет" : info.fields.children?.map((age) => age ?? "?").join(", ") ?? "")
  const [error, setError] = useState("")
  const submit = useMutation({
    mutationFn: (ages: TripFields["children"]) => {
      const updated = { ...fields, children: ages }
      if (info.confirmed && JSON.stringify(updated) === JSON.stringify(info.fields)) return Promise.resolve()
      return api(`/requests/${info.id}`, json("PUT", { fields: updated, revision: info.revision }))
    },
    onSuccess: saved,
  })
  const locked = !info.editable || submit.isPending

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked) return
    const entries = children.trim().toLowerCase()
    const ages = !entries ? null : entries === "нет" ? [] : entries.split(",").map((part) => part.trim())
    if (ages?.some((age) => !/^(?:\?|[0-9]|1[0-7])$/.test(age))) {
      setError("Укажите возраст каждого ребёнка через запятую, «?» для неизвестного возраста или «нет».")
      return
    }
    setError("")
    submit.mutate(ages?.map((age) => age === "?" ? null : Number(age)) ?? null)
  }

  function textField(key: TextField) {
    return <label className="field">{labels[key]}<input maxLength={160} required={key === "destination"}
      placeholder="Уточняется" value={fields[key] ?? ""} data-unknown={fields[key] === null}
      onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>
  }

  function numberField(key: NumericField) {
    return <label className="field">{labels[key]}<input type="number" step={1} min={key.startsWith("budget") ? 0 : 1}
      max={key === "adults" ? 99 : key === "duration" ? 365 : 1_000_000_000}
      placeholder="Уточняется" value={fields[key] ?? ""} data-unknown={fields[key] === null}
      onChange={(event) => setFields({ ...fields, [key]: event.target.value === "" ? null : Number(event.target.value) })} /></label>
  }

  return <div className="request-layout">
    <form className="surface trip-editor" onSubmit={save}>
      <div className="trip-editor-title"><h2>Параметры поездки</h2><p>{info.editable ? "TourMate заполнил поля из переписки. Проверьте и поправьте данные." : "Карточка для просмотра."}</p></div>
      <fieldset className="trip-form" disabled={locked}>
        <section className="trip-section">
          <h3>Маршрут и даты</h3>
          <div className="form-grid">
            {textField("destination")}{textField("departure_city")}
            {(["date_from", "date_to"] as const).map((key) => <label key={key} className="field">{labels[key]}
              <input type="date" value={fields[key] ?? ""} data-unknown={fields[key] === null}
                onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} />
            </label>)}
          </div>
        </section>
        <div className="trip-pair">
          <section className="trip-section"><h3>Туристы</h3>
            <div className="form-grid">{numberField("adults")}
              <label className="field">Возраст детей<input value={children} data-unknown={children === ""} placeholder="Например, 7, ?"
                onChange={(event) => setChildren(event.target.value)} /></label></div>
          </section>
          <section className="trip-section"><h3>Бюджет</h3>
            <div className="form-grid">{numberField("budget_max")}
              <label className="field">Валюта<select value={fields.currency ?? ""} data-unknown={fields.currency === null}
                onChange={(event) => setFields({ ...fields, currency: event.target.value || null })}>
                <option value="">Уточняется</option>{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label></div>
          </section>
        </div>
        <section className="trip-section">
          <h3>Предпочтения</h3>
          <div className="form-grid">{textField("meal_type")}{numberField("duration")}</div>
          <details className="advanced-fields">
            <summary>Добавить детали <ChevronDown size={16} /></summary>
            <div className="form-grid">
              {numberField("budget_min")}{textField("vacation_type")}
              {(["hotel_preferences", "additional_preferences"] as const).map((key) => <label className="field" key={key}>{labels[key]}
                <textarea rows={2} maxLength={1000} value={fields[key] ?? ""}
                  placeholder="Уточняется" onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} />
              </label>)}
            </div>
          </details>
        </section>
      </fieldset>
      {(error || submit.error) && <p className="form-error trip-error" role="alert">{error || submit.error?.message}</p>}
      {info.editable && <div className="trip-footer">
        {!toursAvailable && <span className="form-hint">Подбор туров доступен с тарифа Pro.</span>}
        <Button type="submit" disabled={submit.isPending}>
          {submit.isPending ? "Сохраняем заявку…" : toursAvailable ? "Подобрать туры" : "Сохранить заявку"}
          {toursAvailable ? <ArrowRight size={16} /> : <Check size={16} />}
        </Button>
      </div>}
    </form>
    <aside className="request-aside">
      <section className="surface panel request-source">
        <span className="compact-icon tone-blue"><MessageSquare size={18} /></span>
        <h2>Источник заявки</h2><p>Данные перенесены из диалога с клиентом.</p>
        <Link className="text-link" to={`/conversations?open=${info.conversation_id}`}>Открыть переписку <ArrowRight size={15} /></Link>
      </section>
      {info.questions.length > 0 && <section className="surface panel request-questions">
        <div className="question-title"><Sparkles size={17} /><h2>Что уточнить</h2></div>
        <ul>{info.questions.map((question) => <li key={question}>{question}</li>)}</ul>
      </section>}
    </aside>
  </div>
}

const phases = [
  { id: "details", label: "Заявка", icon: ClipboardList },
  { id: "tours", label: "Подбор туров", icon: MapPin },
  { id: "proposal", label: "Предложение", icon: FileText },
] as const

function ActiveRequest({ id, data, profile }: { id: string; data: Workspace; profile: Profile }) {
  const cache = useQueryClient()
  const query = useQuery({ queryKey: ["trip", id], queryFn: () => api<TripDetail>(`/requests/${id}`) })
  const [phase, setPhase] = useState<Phase>("details")
  const [selected, setSelected] = useState<number[]>([])
  const [comment, setComment] = useState("")
  const [generated, setGenerated] = useState<GeneratedProposal>()
  if (query.isPending) return <Loading label="Загружаем заявку" />
  if (query.isError) return <><PageTitle title="Заявка" back={<RequestBack />} /><ErrorState retry={() => void query.refetch()} /></>
  const info = query.data
  const canChoose = info.editable && Boolean(data.tours.length)
  const current = phases.findIndex((step) => step.id === phase)
  const stageTitle = phase === "details" ? info.client : phase === "tours" ? "Подбор туров" : "Коммерческое предложение"

  function go(next: Phase) {
    setPhase(next)
    window.scrollTo({ top: 0 })
  }

  return <>
    <PageTitle title={stageTitle} back={<RequestBack />}
      summary={phase === "details" ? info.confirmed ? "Подтверждённая заявка" : "Черновик из переписки" : info.client}
      actions={phase === "tours" ? <Button variant="outline" onClick={() => go("details")}><ArrowLeft size={16} />К параметрам</Button> : undefined} />
    {canChoose && <nav className="stage-nav" aria-label="Этапы заявки">
      {phases.map(({ id: step, label, icon: Icon }, index) => <div key={step}>
        {index > 0 && <ChevronRight className="stage-divider" size={15} />}
        {index < current ? <button className="stage-step stage-completed" type="button" onClick={() => go(step)}><Check size={15} />{label}</button>
          : <span className={`stage-step${index === current ? " stage-current" : ""}`} aria-current={index === current ? "step" : undefined}>
            <Icon size={16} />{label}</span>}
      </div>)}
    </nav>}
    {phase === "details" && <TripFieldsForm key={info.revision} info={info} toursAvailable={canChoose} saved={async () => {
      const updated = await query.refetch()
      void cache.invalidateQueries({ queryKey: ["workspace"] })
      if (updated.data?.confirmed && canChoose) go("tours")
    }} />}
    {phase === "tours" && <TourSearch tours={data.tours} fields={info.fields}
      selection={{ ids: selected, update: setSelected, proceed: () => go("proposal") }} />}
    {phase === "proposal" && <ProposalEditor info={info} profile={profile} catalog={data.tours}
      selected={selected} update={setSelected} comment={comment} writeComment={setComment}
      generated={generated} remember={setGenerated} addTours={() => go("tours")} />}
  </>
}

export function RequestWorkspace({ data, profile }: { data: Workspace; profile: Profile }) {
  const { id = "" } = useParams()
  const fixture = data.requests.find((item) => typeof item.id === "number" && String(item.id) === id)
  return fixture ? <FixtureRequest item={fixture} /> : <ActiveRequest key={id} id={id} data={data} profile={profile} />
}
