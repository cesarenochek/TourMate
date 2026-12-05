import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Download, FileUp, Sparkles } from "lucide-react"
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

export function ImportDialog({ close, imported }: { close: () => void; imported: (id: string) => void }) {
  const cache = useQueryClient()
  const [client, setClient] = useState("")
  const [source, setSource] = useState<Source>("Текст")
  const [content, setContent] = useState("")
  const [filename, setFilename] = useState("")
  const [error, setError] = useState("")
  const submit = useMutation({
    mutationFn: () => api<{ id: string }>("/conversations", json("POST", { client, source, content })),
    onSuccess: ({ id }) => { void cache.invalidateQueries({ queryKey: ["workspace"] }); imported(id) },
  })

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

  return <Details title="Импорт переписки" subtitle="Переписка сохранится в ваших диалогах" close={close} wide>
    <form className="workflow-form" onSubmit={(event) => { event.preventDefault(); submit.mutate() }}>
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
      {(error || submit.error) && <p className="form-error" role="alert">{error || submit.error?.message}</p>}
      <div className="workflow-actions">
        {source === "Текст" && <Button variant="outline" onClick={() => { setClient("Елена Смирнова"); setContent(sample) }}>Вставить пример</Button>}
        <Button type="submit" disabled={!content.trim() || submit.isPending}><FileUp size={16} />{submit.isPending ? "Сохраняем…" : "Импортировать"}</Button>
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
  const operation = useMutation({
    mutationFn: () => stored
      ? api<{ id: string }>(`/conversations/${key}/analyze`, { method: "POST" })
      : api<{ id: string }>("/conversations", json("POST", { client: conversation.client, source: "Текст", content: conversation.message })),
    onSuccess: ({ id }) => {
      void cache.invalidateQueries({ queryKey: ["workspace"] })
      void cache.invalidateQueries({ queryKey: ["dialog", key] })
      close()
      navigate(`${stored ? "/requests" : "/conversations"}?open=${id}`)
    },
  })
  const messages = detail.data?.messages ?? [{ text: conversation.message, author: conversation.client, date: null }]
  return <Details title={conversation.client} subtitle={`${conversation.source} · ${shortDate(conversation.date)}`} close={close} wide>
    <dl className="record-fields"><div><dt>Направление</dt><dd>{conversation.destination}</dd></div>
      <div><dt>Менеджер</dt><dd>{conversation.owner}</dd></div></dl>
    {stored && detail.isPending ? <Loading /> : detail.isError ? <ErrorState retry={() => void detail.refetch()} /> :
      <div className="chat-log">{messages.map((message, index) => <div className="message-preview" key={index}>
        <span>{message.author ?? "Переписка"}{message.date && <> · <time dateTime={message.date}>{message.date.replace("T", " ").slice(0, 16)}</time></>}</span>
        <p>{message.text}</p>
      </div>)}</div>}
    {operation.error && <p className="form-error" role="alert">{operation.error.message}</p>}
    <div className="workflow-actions">
      {detail.data?.request_id && <Button variant="outline" asChild><Link to={`/requests?open=${detail.data.request_id}`} onClick={close}>Открыть заявку <ArrowRight size={16} /></Link></Button>}
      {!stored ? <Button disabled={operation.isPending} onClick={() => operation.mutate()}>{operation.isPending ? "Сохраняем…" : "Создать рабочую копию"}</Button>
        : detail.data?.editable && !detail.data.confirmed && <Button disabled={operation.isPending} onClick={() => operation.mutate()}>
          <Sparkles size={16} />{operation.isPending ? "Анализируем…" : detail.data.request_id ? "Повторить анализ" : "Проанализировать переписку"}
        </Button>}
    </div>
    {stored && <p className="panel-subtitle">{provider === "openai" ? "Режим OpenAI. При анализе текст отправляется в API OpenAI." : "Демонстрационный анализатор. Текст обрабатывается локально."}</p>}
  </Details>
}

const compactText = ["destination", "departure_city", "meal_type", "vacation_type"] as const
const numeric = ["duration", "adults", "budget_min", "budget_max"] as const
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
  return <form className="workflow-form" onSubmit={submit}>
    {info.questions.length > 0 && <div className="workflow-notice"><b>Что уточнить у клиента</b>
      <ul>{info.questions.map((question, index) => <li key={index}>{question}</li>)}</ul></div>}
    <fieldset className="workflow-fields" disabled={!info.editable || save.isPending}>
      {compactText.map((key) => <label key={key}>{labels[key]}<input maxLength={160} required={key === "destination"}
        value={fields[key] ?? ""} onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>)}
      {dateKeys.map((key) => <label key={key}>{labels[key]}<input type="date" value={fields[key] ?? ""}
        onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>)}
      {numeric.map((key) => <label key={key}>{labels[key]}<input type="number" step={1} min={key.startsWith("budget") ? 0 : 1}
        max={key === "adults" ? 99 : key === "duration" ? 365 : 1_000_000_000}
        value={fields[key] ?? ""} onChange={(event) => setFields({ ...fields, [key]: event.target.value === "" ? null : Number(event.target.value) })} /></label>)}
      <label>Валюта<select value={fields.currency ?? ""} onChange={(event) => setFields({ ...fields, currency: event.target.value || null })}>
        <option value="">Не указана</option>{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
      <label>Возраст детей<input value={children} placeholder="Например, 7, ?"
        onChange={(event) => setChildren(event.target.value)} /></label>
      {preferences.map((key) => <label key={key}>{labels[key]}<textarea rows={2} maxLength={1000} value={fields[key] ?? ""}
        onChange={(event) => setFields({ ...fields, [key]: event.target.value || null })} /></label>)}
    </fieldset>
    {(error || save.error) && <p className="form-error" role="alert">{error || save.error?.message}</p>}
    {info.editable && <div className="workflow-actions"><Button type="submit" disabled={save.isPending}>
      {save.isPending ? "Сохраняем…" : info.confirmed ? "Сохранить параметры" : "Подтвердить заявку"}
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
  return <Details title={info?.client ?? "Заявка"} subtitle={info?.provider === "openai" ? "Анализ OpenAI" : "Демонстрационный анализ"} close={close} wide>
    {query.isPending ? <Loading /> : query.isError ? <ErrorState retry={() => void query.refetch()} /> :
      <>
        <div className="workflow-tabs">
          <Button size="small" variant={step === "fields" ? "default" : "outline"} onClick={() => setStep("fields")}>Параметры поездки</Button>
          {query.data.confirmed && query.data.editable && <Button size="small" variant={step === "offers" ? "default" : "outline"} onClick={() => setStep("offers")}>Туры и PDF</Button>}
        </div>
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
