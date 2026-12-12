import { useEffect, useRef, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, ClipboardList, FileText, MapPin, MessageSquare, Plus, Search, Sparkles } from "lucide-react"
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom"
import { RemoveRecord } from "@/components/remove-record"
import { Avatar, Blank, ErrorState, Loading, PageTitle, StatusBadge, Working } from "@/components/common"
import { Button } from "@/components/ui/button"
import { api, json, type Profile, type Tour, type TravelRequest, type TripDetail, type TripFields, type Workspace } from "@/lib/api"
import { formatNumber, rubles, shortDate } from "@/lib/format"
import { analyzeFollowUp, ImportDialog } from "./conversations"
import { ProposalEditor, type GeneratedProposal } from "./proposals"
import { TourSearch } from "./tours"

const labels = {
  budget_note: "Комментарий к бюджету", hotel_category: "Категория отеля", restrictions: "Условия для проверки",
  alternative_destinations: "Другие направления", required_features: "Обязательные условия", preferred_features: "Пожелания",
  destination: "Направление", departure_city: "Город вылета", date_from: "Дата начала",
  date_to: "Дата окончания", duration: "Ночей", adults: "Взрослых", children: "Возраст детей",
  duration_max: "Ночей до", period_note: "Ориентир по датам",
  budget_min: "Бюджет от", budget_max: "Бюджет до", currency: "Валюта", meal_type: "Питание",
  hotel_preferences: "Пожелания к отелю", vacation_type: "Тип отдыха", additional_preferences: "Другие пожелания",
}

const currencies = ["RUB", "USD", "EUR", "AED", "TRY", "THB", "CNY", "KZT", "GEL", "VND", "EGP"]
type TextField = "destination" | "departure_city" | "meal_type" | "vacation_type" | "period_note"
type NumericField = "duration" | "duration_max" | "adults" | "budget_min" | "budget_max"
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
    check: "check", review: "review", "Черновик": "review", active: "active", "В работе": "active", complete: "complete", "Готово КП": "complete", closed: "closed",
  }
  const filter = statuses[params.get("status") ?? ""] ?? ""
  if (open) return <Navigate to={`/requests/${encodeURIComponent(open)}`} replace />
  const visible = data.requests.filter((item) => (!filter || (filter === "check" ? item.status === "На проверке" : filter === "review"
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
          <option value="">Все статусы</option><option value="check">На проверке</option><option value="review">Требуется уточнение</option>
          <option value="active">В работе</option><option value="complete">КП сформировано</option><option value="closed">Закрыто</option>
        </select>
      </div>
      {visible.length ? <table className="responsive-table">
        <thead><tr><th>Клиент</th><th>Направление</th><th>Бюджет</th><th>Статус</th><th className="desktop-cell">Дата</th></tr></thead>
        <tbody>{visible.map((item, index) => <tr key={item.id}>
          <td className="table-main"><Link className="table-client" to={`/requests/${item.id}`}><Avatar name={item.client} tone={index} /><span className="request-client">{item.client}</span></Link></td>
          <td data-label="Направление">{item.destination || "Уточняется"}</td><td data-label="Бюджет">{displayBudget(item)}</td>
          <td className="table-status"><StatusBadge status={item.status} /></td>
          <td className="desktop-cell">{shortDate(item.date)}</td>
        </tr>)}</tbody>
      </table> : <Blank title={query || filter ? "Заявки не найдены" : "Заявок пока нет"}>{query || filter
        ? "Измените запрос или сбросьте фильтр." : "Проанализируйте переписку, чтобы добавить первую карточку."}</Blank>}
    </section>
    {importing && <ImportDialog data={data} close={() => setImporting(false)} />}
  </>
}

function RequestBack() {
  return <Link className="text-link back-link" to="/requests"><ArrowLeft size={16} />К заявкам</Link>
}

function agesText(ages: TripFields["children"]) {
  return ages?.length === 0 ? "нет" : ages?.map((age) => age ?? "?").join(", ") ?? ""
}

function readDraft<T>(key: string, revision: number): T | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null")
    if (saved?.revision === revision) return saved.value
  } catch {
    // The form is usable in memory when session storage is disabled.
  }
}

function storeDraft(key: string, revision: number, value: unknown) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify({ revision, value }))
    else sessionStorage.removeItem(key)
  } catch {
    // Server saves remain available when session storage is disabled.
  }
}

function showChange(key: keyof TripFields, value: TripFields[keyof TripFields]) {
  if (value == null) return "Не указано"
  if (Array.isArray(value)) return value.length ? value.map(item => item ?? "?").join(", ") : "Нет"
  if (typeof value === "number") return formatNumber(value)
  return key.startsWith("date_") ? value.split("-").reverse().join(".") : value
}

function TripFieldsForm({ info, toursAvailable, saved, searching, aiAvailable }: {
  info: TripDetail; toursAvailable: boolean; saved: (findTours: boolean) => Promise<void>; searching: boolean; aiAvailable: boolean
}) {
  const storageKey = "tourmate-draft:fields:" + info.id
  const [draft] = useState(() => readDraft<{ fields: TripFields; children: string }>(storageKey, info.revision))
  const [fields, setFields] = useState(draft?.fields ?? info.fields)
  const [children, setChildren] = useState(draft?.children ?? agesText(info.fields.children))
  const [adding, setAdding] = useState(false)
  const pending = info.pending_update
  const { state } = useLocation()
  const changes = pending?.changes
  const keys = Object.keys(changes ?? {}) as (keyof TripFields)[]
  const questions = pending?.questions ?? (pending ? [] : info.questions)
  const retryKey = useRef<string | null>(null)
  const analyze = useMutation({
    mutationFn: () => {
      retryKey.current ??= crypto.randomUUID()
      return analyzeFollowUp(info, retryKey.current)
    },
    onSuccess: () => saved(false),
  })

  function applyChanges(patch: Partial<TripFields>) {
    setFields(previous => ({ ...previous, ...patch }))
    if (patch.children !== undefined) setChildren(agesText(patch.children))
  }

  function matches(key: keyof TripFields, value: TripFields[keyof TripFields] | undefined) {
    return key === "children" ? agesText(value as TripFields["children"]) === children
      : JSON.stringify(fields[key] ?? null) === JSON.stringify(value ?? null)
  }
  const dirty = JSON.stringify(fields) !== JSON.stringify(info.fields) || children !== agesText(info.fields.children)
  useEffect(() => {
    storeDraft(storageKey, info.revision, dirty && info.editable ? { fields, children } : null)
  }, [storageKey, info.revision, info.editable, dirty, fields, children])

  function fieldLabel(key: keyof TripFields, title: string) {
    const original = info.ai_fields
    if (!original) return title
    if (changes && key in changes && matches(key, changes[key])) return <span className="field-caption">{title}<small>Из переписки</small></span>
    const edited = !matches(key, original[key])
    return <span className="field-caption">{title}{edited && <small>Вручную</small>}</span>
  }
  const [error, setError] = useState("")
  const submit = useMutation({
    mutationFn: ({ ages }: { ages: TripFields["children"]; findTours: boolean }) => {
      const updated = { ...fields, children: ages,
        alternative_destinations: fields.alternative_destinations?.map((value) => value.trim()).filter(Boolean) ?? null,
        restrictions: fields.restrictions?.map((value) => value.trim()).filter(Boolean) ?? null,
      }
      if (info.confirmed && !pending && JSON.stringify(updated) === JSON.stringify(info.fields)) return Promise.resolve()
      return api(`/requests/${info.id}`, json("PUT", { fields: updated, revision: info.revision }))
    },
    onSuccess: async (_, { findTours }) => {
      storeDraft(storageKey, info.revision, null)
      await saved(findTours)
    },
  })
  const locked = !info.editable || submit.isPending || searching || analyze.isPending

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked) return
    if (pending && !dirty && !window.confirm("Завершить проверку без изменения параметров? Сообщения останутся в диалоге.")) return
    if (fields.duration_max != null && (!fields.duration || fields.duration_max < fields.duration)) {
      setError("Укажите число ночей от меньшего к большему. Для точного срока оставьте «Ночей до» пустым.")
      return
    }
    const entries = children.trim().toLowerCase()
    const ages = !entries ? null : entries === "нет" ? [] : entries.split(",").map((part) => part.trim())
    if (ages?.some((age) => !/^(?:\?|[0-9]|1[0-7])$/.test(age))) {
      setError("Укажите возраст каждого ребёнка через запятую, «?» для неизвестного возраста или «нет».")
      return
    }
    setError("")
    const action = (event.nativeEvent as SubmitEvent).submitter
    submit.mutate({
      ages: ages?.map((age) => age === "?" ? null : Number(age)) ?? null,
      findTours: action?.getAttribute("value") === "search",
    })
  }

  function textField(key: TextField) {
    return <label className="field">{fieldLabel(key, labels[key])}<input maxLength={160}
      placeholder={key === "period_note" ? "Если даты примерные" : "Уточняется"} value={fields[key] ?? ""}
      data-unknown={fields[key] === null && key !== "period_note"}
      onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>
  }

  function numberField(key: NumericField) {
    return <label className="field">{fieldLabel(key, key === "duration" && fields.duration_max ? "Ночей от" : labels[key])}<input type="number" step={1} min={key.startsWith("budget") ? 0 : 1}
      max={key === "adults" ? 99 : key.startsWith("duration") ? 365 : 1_000_000_000}
      placeholder={key === "duration_max" ? "—" : "Уточняется"} value={fields[key] ?? ""} data-unknown={fields[key] === null && key !== "duration_max"}
      onChange={(event) => setFields({ ...fields, [key]: event.target.value === "" ? null : Number(event.target.value) })} /></label>
  }

  return <div className="request-layout">
    <form className="surface trip-editor" onSubmit={save}>
      <div className="trip-editor-title">
        <div className="trip-heading">
          <h2>Параметры поездки</h2>
          {info.editable && <Button size="small" variant="outline" type="button" disabled={locked || dirty}
            onClick={() => setAdding(true)}><Plus size={16} />Дополнить переписку</Button>}
        </div>
        <p>{!info.editable ? "Карточка для просмотра." : dirty ? "Сохраните правки перед добавлением новых сообщений."
          : "Проверьте данные из переписки. Исправленные поля отмечены «Вручную»."}</p>
      </div>
      <fieldset className="trip-form" disabled={locked}>
        {pending && <section className="follow-panel">
          <h3><Sparkles size={16} />{changes ? "Что изменилось" : "Новые сообщения"}</h3>
          {!changes ? <>
            {state?.id === info.id && state.revision === info.revision && analyze.isIdle &&
              <p className="form-error" role="alert">Сообщения сохранены. {state.error} Повторите сравнение ниже.</p>}
            <p>{aiAvailable ? "Для сравнения в OpenAI отправятся история, новые сообщения и параметры заявки. Будет списана одна обработка. Можно внести правки вручную."
              : "Обновите заявку вручную. Для автоматического сравнения подключите OpenAI."}</p>
            {aiAvailable && <Button type="button" size="small" disabled={dirty} onClick={() => analyze.mutate()}>
              {analyze.isPending ? "Сравниваем…" : "Сравнить с заявкой"}</Button>}
            {analyze.error && <p className="form-error" role="alert">{analyze.error.message}</p>}
          </> : keys.length ? <>
            <p>Отметьте изменения, которые нужно перенести в карточку, затем сохраните заявку.</p>
            {keys.map(key => <label key={key} className="follow-change">
              <input type="checkbox" checked={matches(key, changes[key])} onChange={event =>
                applyChanges({ [key]: event.target.checked ? changes[key] : info.fields[key] })} />
              <span>{labels[key]}<span className="follow-values">{showChange(key, info.fields[key])} → <strong>{showChange(key, changes[key] ?? null)}</strong></span></span>
            </label>)}
            {keys.length > 1 && <button type="button" className="text-link" onClick={() => applyChanges(changes)}>Выбрать все изменения</button>}
          </> : <p>Новых параметров не найдено. Проверьте переписку и сохраните заявку.</p>}
          <Link className="text-link" to={`/conversations?open=${info.conversation_id}`}>К новым сообщениям <ArrowRight size={14} /></Link>
        </section>}
        <section className="trip-section">
          <h3>Маршрут и даты</h3>
          <div className="form-grid">
            {textField("destination")}
            <label className="field">{fieldLabel("alternative_destinations", "Другие направления")}
              <input placeholder="Через запятую" value={fields.alternative_destinations?.join(",") ?? ""}
                onChange={(event) => setFields({ ...fields, alternative_destinations: event.target.value.split(",") })} />
            </label>
            {textField("departure_city")}{textField("period_note")}
            {(["date_from", "date_to"] as const).map((key) => <label key={key} className="field">{fieldLabel(key, labels[key])}
              <input type="date" value={fields[key] ?? ""} data-unknown={fields[key] === null}
                onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} />
            </label>)}
          </div>
        </section>
        <div className="trip-pair">
          <section className="trip-section"><h3>Туристы</h3>
            <div className="form-grid">{numberField("adults")}
              <label className="field">{fieldLabel("children", "Возраст детей")}<input value={children} data-unknown={children === ""} placeholder="Например, 7, ?"
                onChange={(event) => setChildren(event.target.value)} /></label></div>
          </section>
          <section className="trip-section"><h3>Бюджет</h3>
            <div className="form-grid">{numberField("budget_max")}
              <label className="field">{fieldLabel("currency", "Валюта")}<select value={fields.currency ?? ""} data-unknown={fields.currency === null}
                onChange={(event) => setFields({ ...fields, currency: event.target.value || null })}>
                <option value="">Уточняется</option>{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label></div>
            {fields.budget_note && <p className="form-hint budget-note">{fields.budget_note}</p>}
          </section>
        </div>
        <section className="trip-section">
          <h3>Размещение и питание</h3>
          <div className="form-grid stay-fields">{textField("meal_type")}{numberField("duration")}{numberField("duration_max")}
              <label className="field">{fieldLabel("hotel_category", "Категория отеля")}<select value={fields.hotel_category ?? ""} onChange={(event) => {
                setFields({ ...fields, hotel_category: Number(event.target.value) || null })
              }}><option value="">Любая</option>{[1, 2, 3, 4, 5].map((stars) => <option key={stars} value={stars}>{stars}★</option>)}</select></label>
          </div>
          {(["required_features", "preferred_features"] as const).map((field) => <fieldset className="feature-set" key={field}>
            <legend>{fieldLabel(field, field === "required_features" ? "Обязательные условия" : "Пожелания")}</legend>
            {["пляж рядом", "бассейн", "детский клуб", "детский бассейн", "пологий вход", "трансфер"].map((feature) => {
              const chosen = fields[field] ?? []
              const other = field === "required_features" ? "preferred_features" : "required_features"
              return <label key={feature}>
                <input type="checkbox" checked={chosen.includes(feature)} onChange={(event) => {
                  const next = event.target.checked ? [...chosen, feature] : chosen.filter((value) => value !== feature)
                  setFields({ ...fields, [field]: next.length ? next : null,
                    [other]: fields[other]?.filter((value) => value !== feature) ?? null })
                }} />{feature}
              </label>
            })}
          </fieldset>)}
          <details className="advanced-fields" open={Boolean(info.fields.restrictions?.length || info.fields.additional_preferences || info.fields.hotel_preferences)}>
            <summary>Дополнительные параметры <ChevronDown size={16} /></summary>
            <div className="form-grid">
              {numberField("budget_min")}{textField("vacation_type")}
              <label className="field">{fieldLabel("budget_note", "Комментарий к бюджету")}
                <textarea rows={2} maxLength={160} placeholder="Для менеджера" value={fields.budget_note ?? ""}
                  onChange={(event) => setFields({ ...fields, budget_note: event.target.value || null })} /></label>
              <label className="field">{fieldLabel("restrictions", "Условия для ручной проверки")}<textarea rows={2} placeholder="По одному на строку"
                value={fields.restrictions?.join("\n") ?? ""} onChange={(event) =>
                  setFields({ ...fields, restrictions: event.target.value.split("\n") })} />
                <small>Подбор доступен. Перед выпуском КП проверьте условия, которых нет в каталоге.</small></label>

              {(["hotel_preferences", "additional_preferences"] as const).map((key) => <label className="field" key={key}>{fieldLabel(key, labels[key])}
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
        {dirty && <span className="form-hint">Есть несохранённые правки</span>}
        <Button type="submit" value="save" variant={toursAvailable ? "outline" : "default"} disabled={locked}>
          <Check size={16} />{submit.isPending ? "Сохраняем…" : "Сохранить заявку"}
        </Button>
        {toursAvailable && <Button type="submit" value="search" disabled={locked}>
          Подобрать туры <ArrowRight size={16} />
        </Button>}
      </div>}
    </form>
    <aside className="request-aside">
      <section className="surface panel request-source">
        <span className="compact-icon tone-blue"><MessageSquare size={18} /></span>
        <h2>Переписка</h2>
        {info.has_messages ? <Link className="text-link" to={`/conversations?open=${info.conversation_id}`}>Открыть переписку <ArrowRight size={15} /></Link>
          : <p>История сообщений очищена.</p>}
        {adding && <ImportDialog trip={info} aiAvailable={aiAvailable} close={() => setAdding(false)} />}
      </section>
      {info.search_missing.length > 0 && <section className="surface panel request-questions">
        <h2>Для подбора нужны</h2><ul>{info.search_missing.map((item) => <li key={item}>{item}</li>)}</ul>
      </section>}
      {questions.length > 0 && <section className="surface panel request-questions">
        <div className="question-title"><Sparkles size={17} /><h2>{info.confirmed && !pending ? "Вопросы из анализа" : "Что уточнить"}</h2></div>
        <ul>{questions.map((question) => <li key={question}>{question}</li>)}</ul>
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
  const query = useQuery({ queryKey: ["trip", id], queryFn: () => api<TripDetail>(`/requests/${id}`) })
  if (query.isPending) return <Loading label="Загружаем заявку" />
  if (query.isError) return <><PageTitle title="Заявка" back={<RequestBack />} /><ErrorState retry={() => void query.refetch()} /></>
  return <RequestSteps key={query.data.revision} info={query.data} profile={profile} data={data} />
}

type SelectionDraft = { selected: number[]; comment: string; generated?: GeneratedProposal }

function RequestSteps({ info, data, profile }: { info: TripDetail; data: Workspace; profile: Profile }) {
  const { id } = info
  const cache = useQueryClient()
  const [params, setParams] = useSearchParams()
  const storageKey = "tourmate-draft:selection:" + id
  const [draft] = useState(() => readDraft<SelectionDraft>(storageKey, info.revision))
  const [selected, setSelected] = useState<number[]>(draft?.selected ?? [])
  const [comment, setComment] = useState(draft?.comment ?? "")
  const [generated, setGenerated] = useState<GeneratedProposal | undefined>(draft?.generated)
  const canChoose = info.editable && Boolean(data.tours.length)
  const step = params.get("step")
  const phase: Phase = !canChoose || !info.confirmed || info.pending_update ? "details"
    : step === "proposal" && (selected.length || comment) ? "proposal"
    : step === "tours" || step === "proposal" ? "tours" : "details"
  const search = useQuery({
    queryKey: ["tours", id, info.revision],
    queryFn: () => api<{ tours: Tour[]; empty_reason: string | null }>("/requests/" + id + "/tours", { method: "POST" }),
    enabled: phase !== "details",
    refetchOnWindowFocus: false,
  })
  useEffect(() => {
    if (!search.data) return
    const allowed = new Set(search.data.tours.map((tour) => tour.id))
    setSelected((previous) => previous.filter((tour) => allowed.has(tour)))
    void cache.invalidateQueries({ queryKey: ["workspace"] })
  }, [search.data, cache])
  useEffect(() => {
    storeDraft(storageKey, info.revision, info.editable && (selected.length || comment || generated)
      ? { selected, comment, generated } : null)
  }, [storageKey, info.revision, info.editable, selected, comment, generated])

  async function refresh() {
    await Promise.all([cache.invalidateQueries({ queryKey: ["trip", id] }),
      cache.invalidateQueries({ queryKey: ["dialog", info.conversation_id] }),
      cache.invalidateQueries({ queryKey: ["workspace"] })])
  }

  const closeRequest = useMutation({
    mutationFn: () => api(`/requests/${id}/close`, { method: "POST" }),
    onSuccess: refresh,
  })
  const current = phases.findIndex((step) => step.id === phase)
  const stageTitle = phase === "details" ? <span className="request-client">{info.client}</span>
    : phase === "tours" ? "Подбор туров" : "Коммерческое предложение"

  function go(next: Phase) {
    setParams(next === "details" ? {} : { step: next })
    window.scrollTo({ top: 0 })
  }

  return <>
    <PageTitle title={stageTitle} back={<RequestBack />}
      summary={phase === "details" ? info.closed ? "Заявка закрыта" : info.pending_update ? "Проверьте дополнение к заявке" : info.confirmed ? "Параметры сохранены" : "Черновик из переписки" : info.client}
      actions={phase === "tours" ? <Button variant="outline" onClick={() => go("details")}><ArrowLeft size={16} />К параметрам</Button> : undefined} />
    {canChoose && <nav className="stage-nav" aria-label="Этапы заявки">
      {phases.map(({ id: step, label, icon: Icon }, index) => <div key={step}>
        {index > 0 && <ChevronRight className="stage-divider" size={15} />}
        {index < current ? <button className="stage-step stage-completed" type="button" onClick={() => go(step)}><Check size={15} />{label}</button>
          : <span className={`stage-step${index === current ? " stage-current" : ""}`} aria-current={index === current ? "step" : undefined}>
            <Icon size={16} />{label}</span>}
      </div>)}
    </nav>}
    {phase !== "details" && search.isPending && <Working>Подбираем подходящие варианты…</Working>}
    {phase !== "details" && search.error && <div className="form-error section-space" role="alert">
      {search.error.message} <Button variant="outline" onClick={() => go("details")}>Изменить параметры</Button>
    </div>}
    {phase === "details" && <TripFieldsForm info={info} toursAvailable={canChoose} aiAvailable={data.ai_provider === "openai"} searching={closeRequest.isPending}
      saved={async (findTours) => {
        await refresh()
        if (findTours && canChoose) go("tours")
      }} />}
    {phase === "details" && <div className="section-space toolbar">
      <RemoveRecord kind="request" client={info.client} conversationId={info.conversation_id} requestId={info.id}
        hasMessages={info.has_messages} revision={info.revision} disabled={closeRequest.isPending} />
      {info.editable && !info.pending_update && <Button variant="ghost" disabled={closeRequest.isPending} onClick={() => { if (window.confirm("Закрыть заявку? После этого её можно будет только просматривать.")) closeRequest.mutate() }}>Закрыть заявку</Button>}
      {data.proposals.filter((proposal) => proposal.request_id === id).map((proposal) =>
        <Link key={proposal.id} className="text-link" to={`/proposals?open=${proposal.id}`}>КП от {shortDate(proposal.date)}</Link>)}
      {closeRequest.error && <p className="form-error" role="alert">{closeRequest.error.message}</p>}
    </div>}
    {phase === "tours" && search.isSuccess && <TourSearch tours={search.data.tours} emptyReason={search.data.empty_reason} fields={info.fields} manualChecks={info.manual_checks}
      selection={{ ids: selected, update: setSelected, proceed: () => go("proposal") }} />}
    {phase === "proposal" && search.isSuccess && <ProposalEditor info={info} profile={profile} catalog={search.data?.tours ?? []}
      selected={selected} update={setSelected} comment={comment} writeComment={setComment}
      generated={generated} remember={setGenerated} addTours={() => go("tours")} />}
  </>
}

export function RequestWorkspace({ data, profile }: { data: Workspace; profile: Profile }) {
  const { id = "" } = useParams()
  return <ActiveRequest key={id} id={id} data={data} profile={profile} />
}
