import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Check, ChevronDown, Download, LoaderCircle, MessageSquare, Sparkles } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"
import { Details, ErrorState, Loading } from "@/components/common"
import { Button } from "@/components/ui/button"
import {
  api, downloadPdf, json, type Conversation, type Tour, type TripDetail, type TripFields, type Workspace,
} from "@/lib/api"
import { formatNumber, rubles, shortDate } from "@/lib/format"

const sample = "Клиент: Планируем отдых в Турции, вылет из Москвы. 2 взрослых и ребёнку 7 лет. На 7 ночей с 2027-06-15 по 2027-06-22. Бюджет до 220 000 ₽, питание всё включено. Пожелания к отелю: детский клуб и пляж поблизости."
const labels: Record<keyof TripFields, string> = {
  destination: "Направление", departure_city: "Город вылета", date_from: "Дата начала",
  date_to: "Дата окончания", duration: "Ночей", adults: "Взрослых", children: "Возраст детей",
  budget_min: "Бюджет от", budget_max: "Бюджет до", currency: "Валюта", meal_type: "Питание",
  hotel_preferences: "Пожелания к отелю", vacation_type: "Тип отдыха", additional_preferences: "Дополнительные пожелания",
}
const currencies = ["RUB", "USD", "EUR", "AED", "TRY", "THB", "CNY", "KZT", "GEL", "VND", "EGP"]

type Source = "Текст" | "TXT" | "Telegram"

function importConversation(client: string, source: Source, content: string) {
  return api<{ id: string }>("/conversations", json("POST", { client, source, content }))
}

function fillFromConversation(id: string) {
  return api<{ id: string }>(`/conversations/${id}/analyze`, { method: "POST" })
}

export function ImportDialog({ close, provider }: { close: () => void; provider: Workspace["ai_provider"] }) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [client, setClient] = useState("")
  const [source, setSource] = useState<Source>("Текст")
  const [content, setContent] = useState("")
  const [filename, setFilename] = useState("")
  const [error, setError] = useState("")
  const [savedId, setSavedId] = useState<string>()
  const submit = useMutation({
    mutationFn: async (fill: boolean) => {
      const dialogId = savedId ?? (await importConversation(client, source, content)).id
      setSavedId(dialogId)
      if (!fill) return `/conversations?open=${dialogId}`
      const trip = await fillFromConversation(dialogId)
      return `/requests?open=${trip.id}`
    },
    onSuccess: async (path) => {
      await cache.invalidateQueries({ queryKey: ["workspace"] })
      close()
      navigate(path)
    },
    onError: () => { void cache.invalidateQueries({ queryKey: ["workspace"] }) },
  })
  const locked = Boolean(savedId) || submit.isPending

  async function read(file: File | undefined) {
    setContent("")
    setFilename("")
    setError("")
    if (!file) return
    const extension = source === "TXT" ? ".txt" : ".json"
    if (!file.name.toLowerCase().endsWith(extension) || file.size > 60_000) {
      setError(`Выберите файл ${extension} размером до 60 КБ.`)
      return
    }
    try {
      setContent(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()))
      setFilename(file.name)
    } catch {
      setError("Сохраните файл в кодировке UTF-8.")
    }
  }

  return <Details title="Новая заявка из переписки" subtitle="Перенесём сведения о поездке в карточку, которую можно отредактировать."
    close={close} wide busy={submit.isPending}>
    <form className="workflow-form" onSubmit={(event) => { event.preventDefault(); submit.mutate(true) }}>
      <fieldset className="import-fields" disabled={locked}>
        <div className="workflow-fields">
          <label>Имя клиента<input value={client} maxLength={160} onChange={(event) => setClient(event.target.value)} placeholder="Можно оставить пустым" /></label>
          <label>Формат<select value={source} onChange={(event) => {
            setSource(event.target.value as Source); setContent(""); setFilename(""); setError("")
          }}><option>Текст</option><option>TXT</option><option value="Telegram">Telegram Desktop JSON</option></select></label>
        </div>
        {source === "Текст" ? <label>Текст переписки<textarea required rows={7} maxLength={60_000} value={content}
          onChange={(event) => setContent(event.target.value)} placeholder="Вставьте сообщения клиента и менеджера" /></label>
          : <label key={source}>Файл переписки<input type="file" accept={source === "TXT" ? ".txt" : ".json"}
            onChange={(event) => { void read(event.target.files?.[0]) }} />{filename && <small>{filename}</small>}</label>}
        {source === "Текст" && <button className="text-link example-link" type="button" onClick={() => {
          setClient("Елена Смирнова"); setContent(sample)
        }}>Вставить пример</button>}
      </fieldset>
      {submit.isPending && <p className="inline-feedback" role="status"><LoaderCircle className="spinner" size={16} />
        {submit.variables && savedId ? "Читаем переписку и заполняем карточку…" : "Сохраняем переписку…"}</p>}
      {submit.isError && savedId && <p className="inline-feedback">Переписка сохранена. Можно повторить анализ или открыть диалог.</p>}
      {(error || submit.error) && <p className="form-error" role="alert">{error || submit.error?.message}</p>}
      {provider === "openai" && <p className="panel-subtitle">Для автозаполнения текст переписки отправляется в OpenAI.</p>}
      <div className="workflow-actions">
        <Button variant="outline" disabled={!content.trim() || submit.isPending} onClick={() => submit.mutate(false)}>
          {savedId ? "Открыть сохранённый диалог" : "Только сохранить диалог"}
        </Button>
        <Button type="submit" disabled={!content.trim() || submit.isPending}><Sparkles size={16} />
          {submit.isPending ? (submit.variables ? "Заполняем…" : "Сохраняем…") : savedId ? "Повторить анализ" : "Заполнить заявку"}
        </Button>
      </div>
    </form>
  </Details>
}

export function ConversationWorkflow({ conversation, provider, close }: {
  conversation: Conversation; provider: Workspace["ai_provider"]; close: () => void
}) {
  const key = String(conversation.id)
  const stored = typeof conversation.id === "string"
  const cache = useQueryClient()
  const navigate = useNavigate()
  const detail = useQuery({
    queryKey: ["dialog", key], enabled: stored,
    queryFn: () => api<{ messages: { text: string; author: string | null; date: string | null }[];
      request_id: string | null; editable: boolean; confirmed: boolean }>(`/conversations/${key}`),
  })
  const [copyId, setCopyId] = useState<string>()
  const operation = useMutation({
    mutationFn: async () => {
      const dialogId = stored ? key : copyId ?? (await importConversation(conversation.client, "Текст", conversation.message)).id
      if (!stored) setCopyId(dialogId)
      return fillFromConversation(dialogId)
    },
    onSuccess: async ({ id }) => {
      await Promise.all([cache.invalidateQueries({ queryKey: ["workspace"] }), cache.invalidateQueries({ queryKey: ["dialog", key] })])
      close()
      navigate(`/requests?open=${id}`)
    },
    onError: () => { void cache.invalidateQueries({ queryKey: ["workspace"] }) },
  })
  const messages = detail.data?.messages ?? [{ text: conversation.message, author: conversation.client, date: null }]
  return <Details title={conversation.client} subtitle={`${conversation.source} · ${shortDate(conversation.date)}`} close={close} wide busy={operation.isPending}>
    <dl className="record-fields"><div><dt>Направление</dt><dd>{conversation.destination}</dd></div>
      <div><dt>Менеджер</dt><dd>{conversation.owner}</dd></div></dl>
    {stored && detail.isPending ? <Loading /> : detail.isError ? <ErrorState retry={() => void detail.refetch()} /> :
      <div className="chat-log">{messages.map((message, index) => <div className="message-preview" key={index}>
        <span>{message.author ?? "Переписка"}{message.date && <> · <time dateTime={message.date}>{message.date.replace("T", " ").slice(0, 16)}</time></>}</span>
        <p>{message.text}</p>
      </div>)}</div>}
    {operation.error && <p className="form-error" role="alert">{operation.error.message}</p>}
    <div className="workflow-actions">
      {copyId && operation.isError && <Button variant="outline" asChild><Link to={`/conversations?open=${copyId}`} onClick={close}>Открыть сохранённый диалог</Link></Button>}
      {detail.data?.request_id && <Button variant="outline" asChild><Link to={`/requests?open=${detail.data.request_id}`} onClick={close}>Открыть заявку <ArrowRight size={16} /></Link></Button>}
      {(!stored || (detail.data?.editable && !detail.data.confirmed)) && <Button disabled={operation.isPending} onClick={() => operation.mutate()}>
        {operation.isPending ? <LoaderCircle className="spinner" size={16} /> : <Sparkles size={16} />}
        {operation.isPending ? "Заполняем заявку…" : detail.data?.request_id || copyId ? "Повторить анализ" : "Заполнить заявку из диалога"}
      </Button>}
    </div>
    {provider === "openai" && (!stored || (detail.data?.editable && !detail.data.confirmed)) &&
      <p className="panel-subtitle">Для автозаполнения текст переписки отправляется в OpenAI.</p>}
  </Details>
}

type TextField = "destination" | "departure_city" | "meal_type" | "vacation_type"
type NumericField = "duration" | "adults" | "budget_min" | "budget_max"
const dateKeys = ["date_from", "date_to"] as const
const preferences = ["hotel_preferences", "additional_preferences"] as const

function TripForm({ info, saved }: { info: TripDetail; saved: () => void }) {
  const [fields, setFields] = useState(info.fields)
  const [children, setChildren] = useState(info.fields.children?.length === 0 ? "нет" : info.fields.children?.map((age) => age ?? "?").join(", ") ?? "")
  const [error, setError] = useState("")
  const save = useMutation({
    mutationFn: (ages: TripFields["children"]) => api(`/requests/${info.id}`,
      json("PUT", { fields: { ...fields, children: ages }, revision: info.revision })),
    onSuccess: saved,
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = children.trim().toLowerCase()
    const ages = !value ? null : value === "нет" ? [] : value.split(",").map((part) => part.trim())
    if (ages?.some((age) => !/^(?:\?|[0-9]|1[0-7])$/.test(age))) {
      setError("Введите возраст каждого ребёнка через запятую, «?» для неизвестного возраста или «нет».")
      return
    }
    setError("")
    save.mutate(ages?.map((age) => age === "?" ? null : Number(age)) ?? null)
  }
  function textField(key: TextField) {
    return <label>{labels[key]}<input maxLength={160} required={key === "destination"}
      placeholder="Уточняется" value={fields[key] ?? ""}
      onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>
  }

  function numericField(key: NumericField) {
    return <label>{labels[key]}<input type="number" step={1} min={key.startsWith("budget") ? 0 : 1}
      max={key === "adults" ? 99 : key === "duration" ? 365 : 1_000_000_000}
      placeholder="Уточняется" value={fields[key] ?? ""}
      onChange={(event) => setFields({ ...fields, [key]: event.target.value === "" ? null : Number(event.target.value) })} /></label>
  }

  return <form className="workflow-form trip-form" onSubmit={submit}>
    {info.questions.length > 0 && <details className="workflow-notice trip-questions">
      <summary>Что уточнить у клиента <span className="question-count">{info.questions.length}</span><ChevronDown size={16} /></summary>
      <ul>{info.questions.map((question, index) => <li key={index}>{question}</li>)}</ul></details>}
    <fieldset className="trip-fields" disabled={!info.editable || save.isPending}>
      <section className="trip-section">
        <h3>Маршрут и даты</h3>
        <div className="workflow-fields">
          {textField("destination")}{textField("departure_city")}
          {dateKeys.map((key) => <label key={key}>{labels[key]}<input type="date" value={fields[key] ?? ""}
            onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>)}
          {numericField("duration")}
        </div>
      </section>
      <section className="trip-section">
        <h3>Туристы и бюджет</h3>
        <div className="workflow-fields">
          {numericField("adults")}
          <label>Возраст детей<input value={children} placeholder="Например, 7, ?"
            onChange={(event) => setChildren(event.target.value)} /></label>
          {numericField("budget_min")}{numericField("budget_max")}
          <label>Валюта<select value={fields.currency ?? ""} onChange={(event) => setFields({ ...fields, currency: event.target.value || null })}>
            <option value="">Не указана</option>{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
        </div>
      </section>
      <section className="trip-section">
        <h3>Пожелания</h3>
        <div className="workflow-fields">
          {textField("meal_type")}{textField("vacation_type")}
          {preferences.map((key) => <label key={key}>{labels[key]}<textarea rows={2} maxLength={1000} value={fields[key] ?? ""}
            onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>)}
        </div>
      </section>
    </fieldset>
    {(error || save.error) && <p className="form-error" role="alert">{error || save.error?.message}</p>}
    {info.editable && <div className="workflow-actions trip-actions"><Button type="submit" disabled={save.isPending}>
      {!save.isPending && <Check size={16} />}
      {save.isPending ? "Сохраняем…" : info.confirmed ? "Сохранить изменения" : "Подтвердить заявку"}
    </Button></div>}
  </form>
}

function TourSelection({ info, tours }: { info: TripDetail; tours: Tour[] }) {
  const cache = useQueryClient()
  const [selected, setSelected] = useState<number[]>([])
  const [comment, setComment] = useState("")
  const [pdf, setPdf] = useState("")
  const [all, setAll] = useState(false)
  const create = useMutation({
    mutationFn: () => api<{ id: string }>(`/requests/${info.id}/proposals`, json("POST", {
      tour_ids: selected, comment, revision: info.revision,
    })),
    onSuccess: ({ id }) => { setPdf(id); void cache.invalidateQueries({ queryKey: ["workspace"] }) },
  })
  const download = useMutation({ mutationFn: downloadPdf })
  const destination = info.fields.destination?.toLowerCase() ?? ""
  const matching = tours.filter((tour) => `${tour.country} ${tour.resort}`.toLowerCase().includes(destination))
  const visible = (all || !matching.length ? tours : matching).slice().sort((a, b) => a.price - b.price)
  if (!tours.length) return <p className="workflow-notice">Генерация КП доступна начиная с тарифа Pro.</p>
  return <div className="workflow-form">
    <div className="selection-heading"><div><b>Демонстрационные туры</b>
      <p className="panel-subtitle">{matching.length ? "Проверьте выбранные варианты и условия поездки." : "Точного направления в каталоге нет. Доступны другие варианты."}</p></div>
      {matching.length > 0 && matching.length < tours.length && <Button variant="outline" size="small" onClick={() => setAll(!all)}>
        {all ? "По направлению" : "Все туры"}
      </Button>}</div>
    <div className="tour-selection">{visible.map((tour) => <label key={tour.id} className="offer-option">
      <input type="checkbox" checked={selected.includes(tour.id)} disabled={create.isPending || (selected.length >= 6 && !selected.includes(tour.id))}
        onChange={(event) => setSelected(event.target.checked ? [...selected, tour.id] : selected.filter((item) => item !== tour.id))} />
      <span><b>{tour.hotel}</b><small>{tour.country} · {tour.resort} · {tour.nights} ноч. · {tour.meal}</small></span><strong>{rubles(tour.price)}</strong>
    </label>)}</div>
    {selected.length > 0 && <div className="selected-tours">
      {selected.map((id) => <Button key={id} size="small" variant="outline" onClick={() => setSelected(selected.filter((item) => item !== id))}>
        {tours.find((tour) => tour.id === id)?.hotel} ×
      </Button>)}
    </div>}
    <label>Комментарий к предложению<textarea rows={3} value={comment} maxLength={1600}
      onChange={(event) => setComment(event.target.value)} placeholder="Например, какой вариант лучше подходит и почему" /></label>
    {(create.error || download.error) && <p className="form-error" role="alert">{create.error?.message || download.error?.message}</p>}
    <div className="workflow-actions">
      {pdf && <Button variant="outline" disabled={download.isPending} onClick={() => download.mutate(pdf)}><Download size={16} />Скачать PDF</Button>}
      <Button disabled={create.isPending || !selected.length} onClick={() => create.mutate()}>
        {create.isPending ? "Готовим PDF…" : "Сформировать PDF"}
      </Button>
    </div>
    {pdf && <p className="panel-subtitle" role="status">PDF готов и сохранён в коммерческих предложениях.</p>}
  </div>
}

export function RequestWorkflow({ id, data, close }: { id: string; data: Workspace; close: () => void }) {
  const cache = useQueryClient()
  const [step, setStep] = useState<"fields" | "offers">("fields")
  const query = useQuery({ queryKey: ["trip", id], queryFn: () => api<TripDetail>(`/requests/${id}`) })
  const info = query.data
  const subtitle = info?.confirmed ? "Подтверждённая заявка" : "Черновик из переписки"
  return <Details title={info ? `Заявка · ${info.client}` : "Заявка"} subtitle={subtitle} close={close} wide>
    {query.isPending ? <Loading /> : query.isError ? <ErrorState retry={() => void query.refetch()} /> :
      <>
        {query.data.confirmed && query.data.editable && <div className="workflow-tabs" role="group" aria-label="Разделы заявки">
          <Button size="small" variant={step === "fields" ? "default" : "outline"} aria-pressed={step === "fields"} onClick={() => setStep("fields")}>Карточка заявки</Button>
          <Button size="small" variant={step === "offers" ? "default" : "outline"} aria-pressed={step === "offers"} onClick={() => setStep("offers")}>Туры и PDF</Button>
        </div>}
        {(step === "fields" || !query.data.confirmed) && <div className="trip-source">
          <div className="trip-source-icon"><Sparkles size={18} /></div>
          <div><b>Заполнено из переписки</b>
            <p>{query.data.editable ? "Проверьте найденные сведения и исправьте их прямо в карточке. Пустые поля можно заполнить после уточнения." : "Карточка доступна для просмотра. Изменения вносит менеджер, который ведёт диалог."}</p>
          </div>
          <Link className="text-link" to={`/conversations?open=${query.data.conversation_id}`} onClick={close}><MessageSquare size={15} /> Переписка</Link>
        </div>}
        {step === "fields" || !query.data.confirmed
          ? <TripForm key={query.data.revision} info={query.data} saved={async () => {
            await Promise.all([query.refetch(), cache.invalidateQueries({ queryKey: ["workspace"] })])
            setStep("offers")
          }} />
          : <TourSelection key={query.data.revision} info={query.data} tours={data.tours} />}
      </>}
  </Details>
}

export function ProposalDownload({ id }: { id: string }) {
  const download = useMutation({ mutationFn: downloadPdf })
  return <div className="workflow-actions">
    {download.error && <p className="form-error" role="alert">{download.error.message}</p>}
    <Button disabled={download.isPending} onClick={() => download.mutate(id)}><Download size={16} />Скачать PDF</Button>
  </div>
}

export function displayBudget(value: number | null, currency?: string | null) {
  if (value === null) return "Уточняется"
  if (currency === "RUB" || currency === undefined) return rubles(value)
  return `${formatNumber(value)}${currency ? ` ${currency}` : ""}`
}
