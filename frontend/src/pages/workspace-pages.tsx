import { useState } from "react"
import { ArrowRight, Building2, ClipboardList, CreditCard, FileText, MapPin, Plus, Search, Star, UserRound } from "lucide-react"
import { useSearchParams } from "react-router-dom"
import { Avatar, Blank, Details, PageTitle, QuotaCard, StatusBadge } from "@/components/common"
import type { Conversation, Profile, Proposal, Tour, TravelRequest, Workspace } from "@/lib/api"
import { formatNumber, rubles, shortDate } from "@/lib/format"
import { Button } from "@/components/ui/button"
import { ConversationWorkflow, displayBudget, ImportDialog, ProposalDownload, RequestWorkflow } from "./travel-workflow"

function SearchField({ value, change }: { value: string; change: (value: string) => void }) {
  return <label className="search-field"><Search size={17} /><input type="search" aria-label="Поиск по клиенту или направлению"
    placeholder="Клиент или направление" value={value} onChange={(event) => change(event.target.value)} /></label>
}

function isTravelRequest(item: Conversation | TravelRequest): item is TravelRequest {
  return "budget" in item
}

export function Records({ data, profile, kind }: { data: Workspace; profile: Profile; kind: "conversations" | "requests" }) {
  const isRequests = kind === "requests"
  const [query, setQuery] = useState("")
  const [params, setParams] = useSearchParams()
  const [importing, setImporting] = useState(false)
  const open = data[kind].find((item) => String(item.id) === params.get("open"))
  function close() {
    const current = new URLSearchParams(params)
    current.delete("open")
    setParams(current, { replace: true })
  }
  const status = params.get("status") ?? ""
  const filtered = data[kind].filter((item) => (!status || (status === "Черновик"
    ? isTravelRequest(item) && item.confirmed === false : item.status === status))
    && `${item.client} ${item.destination}`.toLowerCase().includes(query.trim().toLowerCase()))

  return <>
    <PageTitle title={isRequests ? "Заявки" : "Диалоги"} summary={isRequests
      ? "Черновики из переписок и подтверждённые заявки клиентов."
      : "История обращений клиентов из разных источников."}
      actions={<Button onClick={() => setImporting(true)}><Plus size={17} />{isRequests ? "Новая заявка" : "Импортировать переписку"}</Button>} />
    <section className="surface directory">
      <div className="directory-controls">
        <SearchField value={query} change={setQuery} />
        <select aria-label="Статус" className="field-control" value={status}
          onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">Все статусы</option>{isRequests ? <option>Черновик</option> : <option>Новый</option>}<option>В работе</option><option>Готово КП</option>
        </select>
      </div>
      {filtered.length > 0 ? <div className="table-scroll">
        <table><thead><tr><th>Клиент</th><th>Направление</th><th>{isRequests ? "Бюджет" : "Источник"}</th>
          {profile.role === "admin" && <th>Менеджер</th>}<th>Статус</th><th>Дата</th></tr></thead>
          <tbody>{filtered.map((item, index) => <tr key={item.id}>
            <td><button className="table-client" onClick={() => {
              const current = new URLSearchParams(params)
              current.set("open", String(item.id))
              setParams(current, { replace: true })
            }}>
              <Avatar name={item.client} tone={index} /><b>{item.client}</b>
            </button></td>
            <td>{item.destination}</td><td>{isTravelRequest(item) ? displayBudget(item.budget, item.currency) : item.source}</td>
            {profile.role === "admin" && <td>{item.owner}</td>}
            <td>{isTravelRequest(item) && item.confirmed === false ? <span className="status status-new"><i />Черновик</span> : <StatusBadge status={item.status} />}</td><td>{shortDate(item.date)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <Blank>Подходящих записей нет.</Blank>}
    </section>
    {importing && <ImportDialog close={() => setImporting(false)} provider={data.ai_provider} />}
    {open && (isTravelRequest(open)
      ? typeof open.id === "string" ? <RequestWorkflow key={open.id} id={open.id} data={data} close={close} />
        : <Details title={open.client} subtitle={`Демонстрационная заявка № ${open.id}`} close={close}>
          <dl className="record-fields"><div><dt>Направление</dt><dd>{open.destination}</dd></div>
            <div><dt>Город вылета</dt><dd>{open.departure}</dd></div>
            <div><dt>Длительность</dt><dd>{open.duration}</dd></div>
            <div><dt>Состав</dt><dd>{open.adults} взр. · {open.children} дет.</dd></div>
            <div><dt>Бюджет</dt><dd>{displayBudget(open.budget, open.currency)}</dd></div>
            <div><dt>Менеджер</dt><dd>{open.owner}</dd></div></dl>
          <StatusBadge status={open.status} />
        </Details>
      : <ConversationWorkflow key={open.id} conversation={open} provider={data.ai_provider} close={close} />)}
  </>
}

export function Tours({ data }: { data: Workspace }) {
  const [country, setCountry] = useState("")
  const [sort, setSort] = useState("default")
  const [open, setOpen] = useState<Tour | null>(null)
  const countries = [...new Set(data.tours.map((tour) => tour.country))]
  const tours = data.tours.filter((tour) => !country || country === tour.country)
  if (sort === "low") tours.sort((first, second) => first.price - second.price)
  if (sort === "high") tours.sort((first, second) => second.price - first.price)

  return <>
    <PageTitle title="Подбор туров" summary="Демонстрационные предложения для знакомства с каталогом." />
    {data.quota.plan === "Basic" ? <section className="surface"><Blank>Подбор туров доступен на тарифах Pro и выше.</Blank></section> : <>
      <div className="surface directory-controls tour-controls">
        <select className="field-control" aria-label="Направление" value={country} onChange={(event) => setCountry(event.target.value)}>
          <option value="">Все направления</option>{countries.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select className="field-control" aria-label="Сортировка" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="default">По умолчанию</option><option value="low">Сначала дешевле</option><option value="high">Сначала дороже</option>
        </select>
      </div>
      <div className="tour-grid">{tours.map((tour) => <article className="surface tour-card" key={tour.id}>
        <div className={`tour-heading tour-tone-${(tour.id - 301) % 4}`}>
          <span><MapPin size={16} />{tour.country} · {tour.resort}</span>
          <span><Star size={15} />{tour.stars}</span>
        </div>
        <div className="tour-body"><h2>{tour.hotel}</h2><p>{tour.nights} ночей · {tour.meal}</p>
          <p>{tour.description}</p><div><strong>{rubles(tour.price)}</strong>
            <button type="button" className="text-link" aria-label={`Подробнее о ${tour.hotel}`}
              onClick={() => setOpen(tour)}>Подробнее <ArrowRight size={16} /></button></div>
        </div>
      </article>)}</div>
    </>}
    {open && <Details title={open.hotel} subtitle={`${open.country} · ${open.resort} · демопредложение`} close={() => setOpen(null)}>
      <p className="record-note">{open.description}</p>
      <dl className="record-fields"><div><dt>Категория</dt><dd>{open.stars}★</dd></div>
        <div><dt>Питание</dt><dd>{open.meal}</dd></div><div><dt>Длительность</dt><dd>{open.nights} ночей</dd></div>
        <div><dt>Стоимость</dt><dd>{rubles(open.price)}</dd></div></dl>
    </Details>}
  </>
}

export function Proposals({ data }: { data: Workspace }) {
  const [open, setOpen] = useState<Proposal | null>(null)
  return <>
    <PageTitle title="Коммерческие предложения" summary="История предложений, подготовленных для клиентов." />
    <section className="surface directory">
      {data.proposals.length > 0 ? <div className="table-scroll">
        <table><thead><tr><th>Предложение</th><th>Клиент</th><th>Стоимость</th><th>Дата</th></tr></thead><tbody>
          {data.proposals.map((item) => <tr key={item.id}>
            <td><button className="table-client" onClick={() => setOpen(item)}>
              <span className="stat-icon stat-blue"><FileText size={17} /></span><b>{item.title}</b></button></td>
            <td>{item.client}</td><td>{item.downloadable ? "от " : ""}{rubles(item.price)}</td><td>{shortDate(item.date)}</td>
          </tr>)}
        </tbody></table>
      </div> : <Blank>{data.quota.plan === "Basic" ? "Генерация КП доступна на тарифах Pro и выше." : "Готовых предложений пока нет."}</Blank>}
    </section>
    {open && <Details title={open.title} subtitle={open.downloadable ? "Сохранённое коммерческое предложение" : "Демонстрационная карточка"} close={() => setOpen(null)}>
      <dl className="record-fields"><div><dt>Клиент</dt><dd>{open.client}</dd></div>
        <div><dt>Стоимость</dt><dd>{open.downloadable ? "от " : ""}{rubles(open.price)}</dd></div>
        <div><dt>Менеджер</dt><dd>{open.owner}</dd></div>
        <div><dt>Дата</dt><dd>{shortDate(open.date)}</dd></div></dl>
      {open.downloadable ? <ProposalDownload id={String(open.id)} />
        : <p className="record-note">PDF-история появляется после создания предложения из подтверждённой заявки.</p>}
    </Details>}
  </>
}

export function Plans({ data }: { data: Workspace }) {
  return <>
    <PageTitle title="Тарифы и лимиты" summary="Тариф и месячный расход учитываются отдельно для каждого менеджера." />
    <div className="plans-layout">
      <QuotaCard quota={data.quota} />
      <section className="surface panel plans-summary">
        <div className="panel-title"><h2>Дополнительные пакеты</h2><CreditCard size={20} /></div>
        <dl className="line-items"><div><dt>500 AI-обработок</dt><dd>4 900 ₽</dd></div>
          <div><dt>100 генераций КП</dt><dd>2 900 ₽</dd></div></dl>
        <p className="panel-subtitle">Начисление пакетов и смена тарифа появятся на этапе администрирования.</p>
      </section>
    </div>
    {data.team.length > 0 && <section className="surface directory">
      <div className="directory-controls"><h2>Расход менеджеров</h2></div>
      <div className="table-scroll"><table><thead><tr><th>Менеджер</th><th>Тариф</th><th>AI-обработки</th><th>Генерации КП</th></tr></thead>
        <tbody>{data.team.map((member, index) => <tr key={member.id}>
          <td><div className="table-client"><Avatar name={member.name} tone={index} /><b>{member.name}</b></div></td>
          <td>{member.quota.plan}</td>
          <td>{formatNumber(member.quota.ai_used)} / {member.quota.ai_limit === null ? "—" : formatNumber(member.quota.ai_limit)}</td>
          <td>{formatNumber(member.quota.pdf_used)} / {member.quota.pdf_limit === null ? "—" : formatNumber(member.quota.pdf_limit)}</td>
        </tr>)}</tbody></table></div>
    </section>}
    <section className="surface directory">
      <div className="directory-controls"><h2>Тарифы</h2></div>
      <div className="table-scroll"><table><thead><tr><th>Тариф</th><th>За менеджера в месяц</th><th>AI-обработки</th><th>Генерации КП</th></tr></thead>
        <tbody>{Object.entries(data.plans).map(([name, plan]) => <tr key={name}>
          <td><b>{name}</b></td><td>{name === "Enterprise" ? "от " : ""}{rubles(plan.price)}</td>
          <td>{plan.ai === null ? "Индивидуально" : formatNumber(plan.ai)}</td>
          <td>{plan.pdf === null ? "Индивидуально" : formatNumber(plan.pdf)}</td>
        </tr>)}</tbody></table></div>
    </section>
  </>
}

export function Settings({ profile }: { profile: Profile }) {
  return <>
    <PageTitle title="Настройки" summary="Профиль пользователя и контакты агентства." />
    <div className="plans-layout">
      <section className="surface panel">
        <div className="panel-title"><h2>Профиль</h2><UserRound size={20} /></div>
        <dl className="line-items"><div><dt>Имя</dt><dd>{profile.name}</dd></div>
          <div><dt>Почта</dt><dd>{profile.email}</dd></div>
          <div><dt>Роль</dt><dd>{profile.role === "admin" ? "Руководитель" : "Менеджер"}</dd></div></dl>
      </section>
      <section className="surface panel">
        <div className="panel-title"><h2>Агентство</h2><Building2 size={20} /></div>
        <dl className="line-items"><div><dt>Название</dt><dd>{profile.agency.name}</dd></div>
          <div><dt>Почта</dt><dd>{profile.agency.email}</dd></div>
          <div><dt>Телефон</dt><dd>{profile.agency.phone}</dd></div></dl>
      </section>
    </div>
    <div className="settings-note"><ClipboardList size={17} /><span>Профиль заполнен вымышленными данными для демонстрации.</span></div>
  </>
}
