import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, FileUp, MessageSquare, Plus, Search, Sparkles } from "lucide-react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { Avatar, Blank, Details, ErrorState, Loading, PageTitle, StatusBadge, Working } from "@/components/common"
import { Button } from "@/components/ui/button"
import { api, ApiError, json, type Conversation, type ConversationDetail, type Workspace } from "@/lib/api"
import { shortDate } from "@/lib/format"

const sample = "Клиент: Планируем отдых в Турции, вылет из Москвы. 2 взрослых и ребёнку 7 лет. На 7 ночей с 2027-06-15 по 2027-06-22. Бюджет до 220 000 ₽, питание всё включено. Пожелания к отелю: детский клуб и пляж поблизости."
type Source = "Текст" | "TXT" | "Telegram"

function importConversation(client: string, source: Source, content: string) {
  return api<{ id: string }>("/conversations", json("POST", { client, source, content }))
}

function analyzeConversation(id: string) {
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
  const operation = useMutation({
    mutationFn: async (analyze: boolean) => {
      const dialogId = savedId ?? (await importConversation(client, source, content)).id
      setSavedId(dialogId)
      if (!analyze) return `/conversations?open=${dialogId}`
      if (savedId) {
        const previous = await api<ConversationDetail>(`/conversations/${savedId}`)
        if (previous.request_id) return `/requests/${previous.request_id}`
      }
      const trip = await analyzeConversation(dialogId)
      return `/requests/${trip.id}`
    },
    onSuccess: async (path) => {
      await cache.invalidateQueries({ queryKey: ["workspace"] })
      close()
      navigate(path)
    },
    onError: () => { void cache.invalidateQueries({ queryKey: ["workspace"] }) },
  })
  const locked = Boolean(savedId) || operation.isPending
  const canSubmit = Boolean(content.trim()) && !operation.isPending
  const requestError = operation.error instanceof ApiError && operation.error.status === 422 && source === "Telegram" && !savedId
    ? "Загрузите файл экспорта одного чата из Telegram Desktop."
    : operation.error?.message

  function select(next: Source) {
    setSource(next)
    setContent("")
    setFilename("")
    setError("")
    operation.reset()
  }

  async function read(file: File | undefined) {
    setContent("")
    setFilename("")
    setError("")
    operation.reset()
    if (!file) return
    const name = file.name.toLowerCase()
    const next = name.endsWith(".json") ? "Telegram" : "TXT"
    if ((!name.endsWith(".txt") && !name.endsWith(".json")) || file.size > 60_000) {
      setError("Выберите текстовый файл или архив переписки Telegram до 60 КБ.")
      return
    }
    try {
      setContent(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()))
      setSource(next)
      setFilename(file.name)
    } catch {
      setError("Сохраните файл в кодировке UTF-8.")
    }
  }

  return <Details title="Новый диалог" subtitle="Добавьте переписку, чтобы TourMate заполнил карточку заявки."
    close={close} busy={operation.isPending}>
    <form className="import-form" onSubmit={(event) => {
      event.preventDefault()
      if (canSubmit) operation.mutate(true)
    }}>
      <fieldset className="form-stack" disabled={locked}>
        <div className="segmented" role="group" aria-label="Способ импорта">
          <button type="button" aria-pressed={source === "Текст"} onClick={() => select("Текст")}><MessageSquare size={16} />Вставить текст</button>
          <button type="button" aria-pressed={source !== "Текст"} onClick={() => select("TXT")}><FileUp size={16} />Загрузить файл</button>
        </div>
        <label className="field">Имя клиента<input value={client} maxLength={160} placeholder="Можно оставить пустым"
          onChange={(event) => setClient(event.target.value)} /></label>
        {source === "Текст" ? <label className="field">Текст переписки<textarea required rows={6} maxLength={60_000} value={content}
          onChange={(event) => setContent(event.target.value)} placeholder="Вставьте сообщения клиента и менеджера" /></label>
          : <label className="field file-field"><span>Файл переписки</span><input type="file" accept=".txt,.json"
            onChange={(event) => { void read(event.target.files?.[0]) }} />
            <small>{filename || "Текстовый файл или экспорт чата Telegram Desktop"}</small></label>}
        <button className="text-link start-link" type="button" onClick={() => {
          select("Текст")
          setClient("Елена Смирнова")
          setContent(sample)
        }}>Использовать демодиалог</button>
      </fieldset>
      {operation.isPending && <Working>{operation.variables && savedId ? "Анализируем переписку и извлекаем параметры поездки…" : "Сохраняем диалог…"}</Working>}
      {operation.isError && savedId && <p className="form-hint">Диалог сохранён. Можно повторить анализ или открыть переписку.</p>}
      {(error || requestError) && <p className="form-error" role="alert">{error || requestError}</p>}
      {provider === "openai" && <p className="form-hint">При анализе текст переписки отправляется в OpenAI.</p>}
      <div className="form-actions">
        <Button variant="ghost" disabled={!canSubmit} onClick={() => operation.mutate(false)}>{savedId ? "Открыть диалог" : "Только сохранить"}</Button>
        <Button type="submit" disabled={!canSubmit}><Sparkles size={16} />{savedId && operation.isError ? "Повторить анализ" : "Проанализировать переписку"}</Button>
      </div>
    </form>
  </Details>
}

function ConversationPanel({ conversation, provider, back }: {
  conversation: Conversation; provider: Workspace["ai_provider"]; back: () => void
}) {
  const key = String(conversation.id)
  const stored = typeof conversation.id === "string"
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [copyId, setCopyId] = useState<string>()
  const detail = useQuery({
    queryKey: ["dialog", key], enabled: stored,
    queryFn: () => api<ConversationDetail>(`/conversations/${key}`),
  })
  const operation = useMutation({
    mutationFn: async () => {
      const dialogId = stored ? key : copyId ?? (await importConversation(conversation.client, "Текст", conversation.message)).id
      if (!stored) setCopyId(dialogId)
      return analyzeConversation(dialogId)
    },
    onSuccess: async ({ id }) => {
      await Promise.all([cache.invalidateQueries({ queryKey: ["workspace"] }), cache.invalidateQueries({ queryKey: ["dialog", key] })])
      navigate(`/requests/${id}`)
    },
    onError: () => { void cache.invalidateQueries({ queryKey: ["workspace"] }) },
  })
  const messages = detail.data?.messages ?? [{ text: conversation.message, author: conversation.client, date: null }]
  const canAnalyze = !stored || Boolean(detail.data?.editable && !detail.data.confirmed)
  const related = detail.data?.request_id

  return <section className="inbox-thread" aria-label="Переписка">
    <div className="thread-heading">
      <Button className="mobile-back" size="icon" variant="ghost" aria-label="К списку диалогов" onClick={back}><ArrowLeft size={20} /></Button>
      <Avatar name={conversation.client} />
      <div className="row-copy"><h2>{conversation.client}</h2><span>{conversation.source} · {shortDate(conversation.date)}</span></div>
      <StatusBadge status={conversation.status} />
    </div>
    {stored && detail.isPending ? <Loading label="Загружаем переписку" /> : detail.isError
      ? <ErrorState retry={() => void detail.refetch()} message="Не удалось загрузить переписку." />
      : <div className="chat-log">
        {messages.map((message, index) => <article className="message-bubble" key={index}>
          <div className="message-meta"><strong>{message.author ?? "Переписка"}</strong>
            {message.date && <time dateTime={message.date}>{message.date.replace("T", " ").slice(0, 16)}</time>}</div>
          <p>{message.text}</p>
        </article>)}
      </div>}
    <div className="thread-actions">
      {operation.isPending && <Working>Анализируем переписку и извлекаем параметры поездки…</Working>}
      {operation.error && <p className="form-error" role="alert">{operation.error.message}</p>}
      {provider === "openai" && canAnalyze && <p className="form-hint">При анализе текст переписки отправляется в OpenAI.</p>}
      <div className="form-actions">
        {copyId && operation.isError && <Link className="text-link" to={`?open=${copyId}`}>Открыть сохранённый диалог</Link>}
        {canAnalyze && related && <Button variant="ghost" disabled={operation.isPending} onClick={() => operation.mutate()}>Обновить черновик</Button>}
        {related ? <Button asChild><Link to={`/requests/${related}`}>Открыть заявку <ArrowRight size={16} /></Link></Button>
          : canAnalyze && <Button disabled={operation.isPending} onClick={() => operation.mutate()}><Sparkles size={16} />
            {copyId && operation.isError ? "Повторить анализ" : "Проанализировать переписку"}</Button>}
      </div>
    </div>
  </section>
}

export function Conversations({ data }: { data: Workspace }) {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("")
  const [importing, setImporting] = useState(false)
  const explicit = params.get("open")
  const visible = data.conversations.filter((item) => (!status || item.status === status)
    && `${item.client} ${item.message} ${item.source}`.toLowerCase().includes(query.trim().toLowerCase()))
  const active = explicit ? data.conversations.find((item) => String(item.id) === explicit) : visible[0]

  return <>
    <PageTitle title="Диалоги" summary="Импортируйте переписку и создавайте заявки из обращений."
      actions={<Button onClick={() => setImporting(true)}><Plus size={18} />Новый диалог</Button>} />
    <div className={`surface inbox${active && explicit ? " inbox-open" : ""}`}>
      <section className="inbox-list" aria-label="Список диалогов">
        <div className="inbox-controls">
          <label className="control search-control"><Search size={16} /><input type="search" aria-label="Поиск по диалогам"
            placeholder="Найти диалог" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <select className="control" aria-label="Статус диалога" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Все статусы</option><option>Новый</option><option>В работе</option><option>Готово КП</option>
          </select>
        </div>
        {visible.length ? <div className="inbox-items">
          {visible.map((item, index) => <Link className="inbox-item" key={item.id} to={`?open=${item.id}`} replace
            aria-current={active?.id === item.id ? "true" : undefined}>
            <Avatar name={item.client} tone={index} />
            <span className="inbox-item-copy">
              <span className="inbox-item-top"><b>{item.client}</b><small>{shortDate(item.date)}</small></span>
              <span className="inbox-excerpt">{item.message}</span>
              <span className="inbox-item-foot"><small>{item.source}</small><StatusBadge status={item.status} /></span>
            </span>
          </Link>)}
        </div> : <Blank title={query || status ? "Диалоги не найдены" : "Диалогов пока нет"}>{query || status ? "Измените запрос или сбросьте фильтр." : "Добавьте первую переписку."}</Blank>}
      </section>
      {active ? <ConversationPanel key={active.id} conversation={active} provider={data.ai_provider}
        back={() => setParams({}, { replace: true })} />
        : <div className="inbox-placeholder"><Blank title="Выберите диалог">Здесь будет показана история переписки.</Blank></div>}
    </div>
    {importing && <ImportDialog close={() => setImporting(false)} provider={data.ai_provider} />}
  </>
}
