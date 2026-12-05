import { useState } from "react"
import { ArrowRight, CalendarDays, ClipboardList, Clock3, FileText, MessageSquare } from "lucide-react"
import { Link } from "react-router-dom"
import { Avatar, Blank, Details, PageTitle, QuotaCard, StatusBadge } from "@/components/common"
import { Button } from "@/components/ui/button"
import type { Conversation, Profile, Workspace } from "@/lib/api"
import { shortDate } from "@/lib/format"

export function ConversationDetails({ conversation, close }: { conversation: Conversation; close: () => void }) {
  return <Details title={conversation.client} subtitle={`${conversation.source} · ${shortDate(conversation.date)}`} close={close}>
    <dl className="record-fields"><div><dt>Направление</dt><dd>{conversation.destination}</dd></div>
      <div><dt>Менеджер</dt><dd>{conversation.owner}</dd></div></dl>
    <div className="message-preview"><span>{conversation.client}</span><p>{conversation.message}</p></div>
  </Details>
}

export function Dashboard({ data, profile }: { data: Workspace; profile: Profile }) {
  const [period, setPeriod] = useState("30")
  const [open, setOpen] = useState<Conversation | null>(null)
  const moscowDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date())
  const minDate = Date.parse(moscowDate) - (Number(period) - 1) * 86_400_000
  const within = <T extends { date: string }>(items: T[]) => items.filter((item) => Date.parse(item.date) >= minDate)
  const conversations = within(data.conversations)
  const requests = within(data.requests)
  const proposals = within(data.proposals)
  const stats = [
    { label: "Диалоги", number: conversations.length, icon: MessageSquare, color: "blue", to: "/conversations" },
    { label: "Заявки", number: requests.length, icon: ClipboardList, color: "purple", to: "/requests" },
    { label: "Готовые КП", number: proposals.length, icon: FileText, color: "green", to: "/proposals" },
    { label: "Активные заявки", number: requests.filter((item) => item.status === "В работе").length, icon: Clock3, color: "orange", to: "/requests?status=В+работе" },
  ]

  return <>
    <PageTitle title="Обзор" summary={profile.role === "admin"
      ? "Работа с обращениями и лимиты сотрудников агентства."
      : "Следите за обращениями, заявками и личными лимитами."}
      actions={<label className="period-filter"><CalendarDays size={17} /><select aria-label="Период данных"
        value={period} onChange={(event) => setPeriod(event.target.value)}>
        <option value="30">Последние 30 дней</option><option value="7">Последние 7 дней</option><option value="1">Сегодня</option>
      </select></label>} />

    <section className="dashboard-hero">
      <div>
        <h2>Добрый день, {profile.name.split(" ")[0]}!</h2>
        <p>Откройте свежие обращения, чтобы продолжить работу с клиентами.</p>
        <Button asChild variant="white"><Link to="/conversations">К диалогам <ArrowRight size={16} /></Link></Button>
      </div>
    </section>

    <div className="stats-grid">
      {stats.map(({ label, number, icon: Icon, color, to }) => <Link className="surface stat-card" key={label} to={to}>
        <span className={`stat-icon stat-${color}`}><Icon size={20} strokeWidth={1.8} /></span>
        <ArrowRight className="stat-arrow" size={17} />
        <strong>{number}</strong><span className="stat-label">{label}</span>
      </Link>)}
    </div>

    <div className="dashboard-grid">
      <section className="surface activity-card">
        <div className="activity-header">
          <div><h2>Последние диалоги</h2><p className="panel-subtitle">Обращения за выбранный период</p></div>
          <Link className="text-link" to="/conversations">Все диалоги <ArrowRight size={16} /></Link>
        </div>
        {conversations.length > 0 ? <div className="activity-list">
          {conversations.slice(0, 4).map((item, index) => <button className="activity-row" key={item.id} onClick={() => setOpen(item)}>
            <Avatar name={item.client} tone={index} />
            <span className="activity-client"><b>{item.client}</b><span>{item.destination} · {item.source}</span></span>
            <StatusBadge status={item.status} />
            <span className="activity-date">{shortDate(item.date)}</span>
          </button>)}
        </div> : <Blank>За этот период обращений нет.</Blank>}
      </section>
      <QuotaCard quota={data.quota} link />
    </div>
    {open && <ConversationDetails conversation={open} close={() => setOpen(null)} />}
    {data.team.length > 0 && <section className="surface panel team-preview">
      <div className="panel-title"><h2>Менеджеры агентства</h2><Link className="text-link" to="/plans">Лимиты команды <ArrowRight size={16} /></Link></div>
      <div className="team-names">{data.team.map((person, index) => <span key={person.id}><Avatar name={person.name} tone={index} />{person.name}</span>)}</div>
    </section>}
  </>
}
