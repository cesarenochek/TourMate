import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, FileUp, MessageSquare, Plus, Search, Sparkles } from "lucide-react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { Avatar, Blank, Details, ErrorState, Loading, PageTitle, StatusBadge, Working } from "@/components/common"
import { Button } from "@/components/ui/button"
import { api, ApiError, json, statuses, type Conversation, type ConversationDetail, type TripDetail, type Workspace } from "@/lib/api"
import { shortDate } from "@/lib/format"

type Source = "Текст" | "TXT" | "Telegram"

export function ImportDialog({ close, trip }: { close: () => void; trip?: TripDetail }) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [client, setClient] = useState(trip?.client ?? "")
  const [source, setSource] = useState<Source>("Текст")
  const [content, setContent] = useState("")
  const [filename, setFilename] = useState("")
  const [error, setError] = useState("")
  const [channel, setChannel] = useState("")
  const fileVersion = useRef(0)
  const operation = useMutation({
    mutationFn: () => api<{ id: string }>(trip ? `/requests/${trip.id}/messages` : "/conversations", json("POST", {
      client, source, content, channel: channel || null, revision: trip?.revision,
    })),
    onSuccess: async ({ id }) => {
      await Promise.all([cache.invalidateQueries({ queryKey: ["workspace"] }),
        cache.invalidateQueries({ queryKey: ["dialog", trip?.conversation_id ?? id] }),
        ...(trip ? [cache.invalidateQueries({ queryKey: ["trip", trip.id] })] : [])])
      close()
      if (trip) window.scrollTo({ top: 0 })
      else navigate(`/conversations?open=${id}`)
    },
  })
  const canSubmit = !error && Boolean(content.trim()) && (source === "Telegram" || Boolean(client.trim())) && !operation.isPending
  const requestError = !trip && operation.error instanceof ApiError && operation.error.status === 422 && source === "Telegram"
    ? "Загрузите файл экспорта одного чата из Telegram Desktop."
    : operation.error?.message

  function select(next: Source) {
    fileVersion.current++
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
    const reading = ++fileVersion.current
    if (!file) return
    const name = file.name.toLowerCase()
    const next = name.endsWith(".json") ? "Telegram" : "TXT"
    if ((!name.endsWith(".txt") && !name.endsWith(".json")) || file.size > 60_000) {
      setError("Выберите текстовый файл или архив переписки Telegram до 60 КБ.")
      return
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())
      if (reading !== fileVersion.current) return
      if (!text.trim()) {
        setError("В файле нет сообщений. Выберите другой файл.")
        return
      }
      setContent(text)
      setSource(next)
      setFilename(file.name)
    } catch {
      if (reading !== fileVersion.current) return
      setError("Сохраните файл в кодировке UTF-8.")
    }
  }

  return <Details title={trip ? "Дополнить переписку" : "Новый диалог"} subtitle={trip
    ? `${client} · Добавьте новые сообщения этого клиента. Параметры заявки останутся прежними до вашей проверки.`
    : "После импорта проверьте сообщения и запустите AI-анализ."}
    close={() => {
      if (!content.trim() || window.confirm("Закрыть окно и отменить импорт этой переписки?")) close()
    }} busy={operation.isPending}>
    <form className="import-form" onSubmit={(event) => {
      event.preventDefault()
      if (canSubmit) operation.mutate()
    }}>
      <fieldset className="form-stack" disabled={operation.isPending}>
        <div className="segmented" role="group" aria-label="Способ импорта">
          <button type="button" aria-pressed={source === "Текст"} onClick={() => select("Текст")}><MessageSquare size={16} />Вставить текст</button>
          <button type="button" aria-pressed={source !== "Текст"} onClick={() => select("TXT")}><FileUp size={16} />Загрузить файл</button>
        </div>
        {!trip && <><label className="field">Имя клиента<input value={client} maxLength={160} required={source !== "Telegram"} placeholder={source === "Telegram" ? "Из экспорта Telegram" : "Введите имя клиента"}
          onChange={(event) => setClient(event.target.value)} /></label>
        <label className="field">Источник обращения<select value={channel} onChange={(event) => setChannel(event.target.value)}>
          <option value="">По формату переписки</option><option>Telegram</option><option>WhatsApp</option><option>Почта</option><option>Другое</option>
        </select></label></>}
        {source === "Текст" ? <label className="field">Текст переписки<textarea required rows={6} maxLength={60_000} value={content}
          onChange={(event) => setContent(event.target.value)} placeholder="Вставьте сообщения клиента и менеджера" /></label>
          : <><label className="field file-field"><span>Файл переписки</span><input type="file" accept=".txt,.json"
            onChange={(event) => { void read(event.target.files?.[0]) }} />
            <small>{filename || "TXT или JSON из Telegram Desktop, до 60 КБ"}</small></label>
            {filename && <label className="field">Содержимое файла<textarea rows={6} maxLength={60_000}
              value={content} onChange={(event) => setContent(event.target.value)} /></label>}</>}
      </fieldset>
      {operation.isPending && <Working>Сохраняем диалог…</Working>}
      {(error || requestError) && <p className="form-error" role="alert">{error || requestError}</p>}
      <div className="form-actions"><Button type="submit" disabled={!canSubmit}>{trip ? "Добавить сообщения" : "Импортировать переписку"}</Button></div>
    </form>
  </Details>
}

function ConversationPanel({ conversation, provider, proposal, back }: {
  conversation: Conversation; proposal?: string; provider: Workspace["ai_provider"]; back: () => void
}) {
  const key = String(conversation.id)
  const cache = useQueryClient()
  const navigate = useNavigate()
  const retryKey = useRef<string | null>(null)
  const detail = useQuery({
    queryKey: ["dialog", key],
    queryFn: () => api<ConversationDetail>(`/conversations/${key}`),
  })
  const operation = useMutation({
    mutationFn: () => {
      retryKey.current ??= crypto.randomUUID()
      return api<{ id: string }>(`/conversations/${key}/analyze`, {
        method: "POST", headers: { "Idempotency-Key": retryKey.current },
      })
    },
    onSuccess: async ({ id }) => {
      retryKey.current = null
      await Promise.all([cache.invalidateQueries({ queryKey: ["workspace"] }), cache.invalidateQueries({ queryKey: ["dialog", key] }),
        cache.invalidateQueries({ queryKey: ["trip", id] })])
      navigate(`/requests/${id}`)
    },
    onError: () => { void cache.invalidateQueries({ queryKey: ["workspace"] }) },
  })
  const messages = detail.data?.messages ?? [{ text: conversation.message, author: conversation.client, date: null }]
  const pendingStart = detail.data?.pending_start
  const newMessage = useRef<HTMLElement>(null)
  useEffect(() => {
    if (pendingStart != null) newMessage.current?.scrollIntoView({ block: "nearest" })
  }, [pendingStart])
  const canAnalyze = Boolean(detail.data?.editable && !detail.data.confirmed && pendingStart == null)
  const related = detail.data?.request_id
  const resume = ["Туры подобраны", "Готова к подбору"].includes(conversation.status)
  const showPdf = conversation.status === "КП сформировано" && proposal

  return <section className="inbox-thread" aria-label="Переписка">
    <div className="thread-heading">
      <Button className="mobile-back" size="icon" variant="ghost" aria-label="К списку диалогов" onClick={back}><ArrowLeft size={20} /></Button>
      <Avatar name={conversation.client} />
      <div className="row-copy"><h2>{conversation.client}</h2><span>{conversation.source} · {shortDate(conversation.date)}</span></div>
      <StatusBadge status={conversation.status} />
    </div>
    {detail.isPending ? <Loading label="Загружаем переписку" /> : detail.isError
      ? <ErrorState retry={() => void detail.refetch()} message="Не удалось загрузить переписку." />
      : <div className="chat-log">
        {messages.map((message, index) => <article ref={index === pendingStart ? newMessage : undefined}
          className={(message.role ? message.role === "менеджер"
            : message.author === conversation.owner || message.author?.toLowerCase() === "менеджер")
              ? "message-bubble outgoing" : "message-bubble"} key={index}>
          {index === pendingStart && <small className="follow-marker">Новые сообщения</small>}
          <div className="message-meta"><strong>{message.author ?? "Переписка"}</strong>
            {message.date && <time dateTime={message.date}>{message.date.replace("T", " ").slice(0, 16)}</time>}</div>
          <p>{message.text}</p>
        </article>)}
      </div>}
    <div className="thread-actions">
      {operation.isPending && <Working>Анализируем переписку и извлекаем параметры поездки…</Working>}
      {operation.error && <p className="form-error" role="alert">{operation.error.message}</p>}
      {provider === "openai" && canAnalyze && <p className="form-hint">При анализе текст переписки отправляется в OpenAI.</p>}
      {provider === "unavailable" && canAnalyze && <p className="form-hint">Для анализа подключите OpenAI в настройках запуска. <Link className="text-link" to="/settings">Настройки</Link></p>}
      <div className="form-actions">
        {canAnalyze && related && <Button variant="ghost" disabled={operation.isPending || provider === "unavailable"} onClick={() => operation.mutate()}>Обновить черновик</Button>}
        {related && (resume || showPdf) && <Link className="text-link" to={"/requests/" + related}>К заявке</Link>}
        {related ? <Button asChild><Link to={showPdf ? "/proposals?open=" + proposal : "/requests/" + related + (resume ? "?step=tours" : "")}>
          {showPdf ? "Открыть предложение" : resume ? "Продолжить подбор" : "Открыть заявку"} <ArrowRight size={16} /></Link></Button>
          : canAnalyze && <Button disabled={operation.isPending || provider === "unavailable"} onClick={() => operation.mutate()}><Sparkles size={16} />
            Проанализировать переписку</Button>}
      </div>
    </div>
  </section>
}

export function Conversations({ data }: { data: Workspace }) {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState("")
  const filter = params.get("status")
  const status = filter === "new" ? "Новый диалог" : filter ?? ""
  const listParams = status ? { status } : undefined
  const [importing, setImporting] = useState(false)
  const explicit = params.get("open")
  const visible = data.conversations.filter((item) => (!status || item.status === status)
    && `${item.client} ${item.message} ${item.source}`.toLowerCase().includes(query.trim().toLowerCase()))
  const active = explicit ? visible.find((item) => item.id === explicit) : visible[0]

  return <>
    <PageTitle title="Диалоги" summary="Импортируйте переписку и создавайте заявки из обращений."
      actions={<Button onClick={() => setImporting(true)}><Plus size={18} />Новый диалог</Button>} />
    <div className={`surface inbox${active && explicit ? " inbox-open" : ""}`}>
      <section className="inbox-list" aria-label="Список диалогов">
        <div className="inbox-controls">
          <label className="control search-control"><Search size={16} /><input type="search" aria-label="Поиск по диалогам"
            placeholder="Найти диалог" value={query} onChange={(event) => { setQuery(event.target.value); setParams(listParams, { replace: true }) }} /></label>
          <select className="control" aria-label="Статус диалога" value={status} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
            <option value="">Все статусы</option>{statuses.map((value) => <option key={value}>{value}</option>)}
          </select>
        </div>
        {visible.length ? <div className="inbox-items">
          {visible.map((item, index) => <Link className="inbox-item" key={item.id} to={{ search: new URLSearchParams({ ...listParams, open: item.id }).toString() }} replace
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
        proposal={data.proposals.find((item) => item.request_id === active.request_id)?.id}
        back={() => setParams(listParams, { replace: true })} />
        : <div className="inbox-placeholder"><Blank title="Выберите диалог">Здесь будет показана история переписки.</Blank></div>}
    </div>
    {importing && <ImportDialog close={() => { setImporting(false); setQuery("") }} />}
  </>
}
