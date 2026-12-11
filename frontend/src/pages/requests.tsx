import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, ClipboardList, FileText, MapPin, MessageSquare, Plus, Search, Sparkles } from "lucide-react"
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom"
import { Avatar, Blank, ErrorState, Loading, PageTitle, StatusBadge, Working } from "@/components/common"
import { Button } from "@/components/ui/button"
import { api, json, type Profile, type Tour, type TravelRequest, type TripDetail, type TripFields, type Workspace } from "@/lib/api"
import { formatNumber, rubles, shortDate } from "@/lib/format"
import { ImportDialog } from "./conversations"
import { ProposalEditor, type GeneratedProposal } from "./proposals"
import { TourSearch } from "./tours"

const labels = {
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

export function Requests({ data }: { data: Workspace }) {
  const [query, setQuery] = useState("")
  const [params, setParams] = useSearchParams()
  const [importing, setImporting] = useState(false)
  const open = params.get("open")
  const statuses: Record<string, string> = {
    review: "review", "Черновик": "review", active: "active", "В работе": "active", complete: "complete", "Готово КП": "complete", closed: "closed",
  }
  const filter = statuses[params.get("status") ?? ""] ?? ""
  if (open) return <Navigate to={`/requests/${encodeURIComponent(open)}`} replace />
  const visible = data.requests.filter((item) => (!filter || (filter === "review"
    ? item.status === "Требуется уточнение" : filter === "active" ? !["Закрыто", "КП сформировано"].includes(item.status) : item.status === (filter === "closed" ? "Закрыто" : "КП сформировано")))
    && `${item.client} ${item.destination} ${item.owner}`.toLowerCase().includes(query.trim().toLowerCase()))

  return <>
    <PageTitle title="Заявки" summary="Черновики из переписок и подтверждённые заявки клиентов."
      actions={<Button onClick={() => setImporting(true)}><Plus size={18} />Новый диалог</Button>} />
    <section className="surface directory">
      <div className="directory-controls">
        <label className="control search-control"><Search size={16} /><input type="search" aria-label="Поиск по заявкам"
          placeholder="Клиент или направление" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <select className="control" aria-label="Статус заявки" value={filter}
          onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">Все статусы</option><option value="review">Требуется уточнение</option>
          <option value="active">В работе</option><option value="complete">КП сформировано</option><option value="closed">Закрыто</option>
        </select>
      </div>
      {visible.length ? <table className="responsive-table">
        <thead><tr><th>Клиент</th><th>Направление</th><th>Бюджет</th><th>Статус</th><th className="desktop-cell">Дата</th></tr></thead>
        <tbody>{visible.map((item, index) => <tr key={item.id}>
          <td className="table-main"><Link className="table-client" to={`/requests/${item.id}`}><Avatar name={item.client} tone={index} /><b>{item.client}</b></Link></td>
          <td data-label="Направление">{item.destination || "Уточняется"}</td><td data-label="Бюджет">{displayBudget(item)}</td>
          <td className="table-status"><StatusBadge status={item.status} /></td>
          <td className="desktop-cell">{shortDate(item.date)}</td>
        </tr>)}</tbody>
      </table> : <Blank title={query || filter ? "Заявки не найдены" : "Заявок пока нет"}>{query || filter
        ? "Измените запрос или сбросьте фильтр." : "Проанализируйте переписку, чтобы добавить первую карточку."}</Blank>}
    </section>
    {importing && <ImportDialog close={() => setImporting(false)} />}
  </>
}

function RequestBack() {
  return <Link className="text-link back-link" to="/requests"><ArrowLeft size={16} />К заявкам</Link>
}

function TripFieldsForm({ info, toursAvailable, saved, searching }: {
  info: TripDetail; toursAvailable: boolean; saved: () => Promise<void>; searching: boolean
}) {
  const [fields, setFields] = useState(info.fields)
  const [children, setChildren] = useState(info.fields.children?.length === 0 ? "нет" : info.fields.children?.map((age) => age ?? "?").join(", ") ?? "")
  const [error, setError] = useState("")
  const submit = useMutation({
    mutationFn: (ages: TripFields["children"]) => {
      const updated = { ...fields, children: ages,
        alternative_destinations: fields.alternative_destinations?.map((value) => value.trim()).filter(Boolean) ?? null,
        restrictions: fields.restrictions?.map((value) => value.trim()).filter(Boolean) ?? null,
      }
      if (info.confirmed && JSON.stringify(updated) === JSON.stringify(info.fields)) return Promise.resolve()
      return api(`/requests/${info.id}`, json("PUT", { fields: updated, revision: info.revision }))
    },
    onSuccess: saved,
  })
  const locked = !info.editable || submit.isPending || searching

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
    return <label className="field">{labels[key]}<input maxLength={160}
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
          <details className="advanced-fields" open={Boolean(info.fields.restrictions?.length)}>
            <summary>Добавить детали <ChevronDown size={16} /></summary>
            <div className="form-grid">
              {numberField("budget_min")}{textField("vacation_type")}
              <label className="field">Альтернативные направления<textarea rows={2} placeholder="По одному на строку"
                value={fields.alternative_destinations?.join("\n") ?? ""} onChange={(event) =>
                  setFields({ ...fields, alternative_destinations: event.target.value.split("\n") })} /></label>
              <label className="field">Категория отеля<select value={fields.hotel_category ?? ""} onChange={(event) => {
                setFields({ ...fields, hotel_category: Number(event.target.value) || null })
              }}><option value="">Любая</option>{[1, 2, 3, 4, 5].map((stars) => <option key={stars} value={stars}>{stars}★</option>)}</select></label>
              {(["required_features", "preferred_features"] as const).map((field) => <label className="field" key={field}>
                {field === "required_features" ? "Обязательные условия" : "Желательные характеристики"}
                <select multiple value={fields[field] ?? []} onChange={(event) => {
                  setFields({ ...fields, [field]: Array.from(event.target.selectedOptions, (option) => option.value) })
                }}>{["пляж рядом", "бассейн", "детский клуб", "детский бассейн", "пологий вход", "трансфер"]
                  .map((feature) => <option key={feature}>{feature}</option>)}</select>
              </label>)}
              <label className="field">Условия для ручной проверки<textarea rows={2} placeholder="По одному на строку"
                value={fields.restrictions?.join("\n") ?? ""} onChange={(event) =>
                  setFields({ ...fields, restrictions: event.target.value.split("\n") })} /></label>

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
        <Button type="submit" disabled={locked}>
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
  const search = useMutation({
    mutationFn: () => api<{ tours: Tour[] }>(`/requests/${id}/tours`, { method: "POST" }),
    onSuccess: ({ tours }) => {
      const allowed = new Set(tours.map((tour) => tour.id))
      setSelected((previous) => previous.filter((tour) => allowed.has(tour)))
      void cache.invalidateQueries({ queryKey: ["workspace"] })
      go("tours")
    },
  })
  const closeRequest = useMutation({
    mutationFn: () => api(`/requests/${id}/close`, { method: "POST" }),
    onSuccess: async () => {
      await query.refetch()
      void cache.invalidateQueries({ queryKey: ["workspace"] })
    },
  })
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
      summary={phase === "details" ? info.closed ? "Заявка закрыта" : info.confirmed ? "Параметры сохранены" : "Черновик из переписки" : info.client}
      actions={phase === "tours" ? <Button variant="outline" onClick={() => go("details")}><ArrowLeft size={16} />К параметрам</Button> : undefined} />
    {canChoose && <nav className="stage-nav" aria-label="Этапы заявки">
      {phases.map(({ id: step, label, icon: Icon }, index) => <div key={step}>
        {index > 0 && <ChevronRight className="stage-divider" size={15} />}
        {index < current ? <button className="stage-step stage-completed" type="button" onClick={() => go(step)}><Check size={15} />{label}</button>
          : <span className={`stage-step${index === current ? " stage-current" : ""}`} aria-current={index === current ? "step" : undefined}>
            <Icon size={16} />{label}</span>}
      </div>)}
    </nav>}
    {search.isPending && <Working>Подбираем подходящие варианты…</Working>}
    {search.error && phase === "details" && <p className="form-error section-space" role="alert">{search.error.message}</p>}
    {phase === "details" && <TripFieldsForm key={info.revision} info={info} toursAvailable={canChoose} searching={search.isPending} saved={async () => {
      const updated = await query.refetch()
      void cache.invalidateQueries({ queryKey: ["workspace"] })
      if (updated.data?.confirmed && canChoose) search.mutate()
    }} />}
    {phase === "details" && <div className="section-space toolbar">
      {info.editable && <Button variant="ghost" disabled={closeRequest.isPending} onClick={() => closeRequest.mutate()}>Закрыть заявку</Button>}
      {data.proposals.filter((proposal) => proposal.request_id === id).map((proposal) =>
        <Link key={proposal.id} className="text-link" to={`/proposals?open=${proposal.id}`}>КП от {shortDate(proposal.date)}</Link>)}
      {closeRequest.error && <p className="form-error" role="alert">{closeRequest.error.message}</p>}
    </div>}
    {phase === "tours" && <TourSearch tours={search.data?.tours ?? []} fields={info.fields}
      selection={{ ids: selected, update: setSelected, proceed: () => go("proposal") }} />}
    {phase === "proposal" && <ProposalEditor info={info} profile={profile} catalog={search.data?.tours ?? []}
      selected={selected} update={setSelected} comment={comment} writeComment={setComment}
      generated={generated} remember={setGenerated} addTours={() => go("tours")} />}
  </>
}

export function RequestWorkspace({ data, profile }: { data: Workspace; profile: Profile }) {
  const { id = "" } = useParams()
  return <ActiveRequest key={id} id={id} data={data} profile={profile} />
}
