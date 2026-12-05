import { useState } from "react"
import { ArrowRight, CalendarDays, ClipboardList, Clock3, FileText, MessageSquare, Plus } from "lucide-react"
import { Link } from "react-router-dom"
import { Avatar, Blank, PageTitle, QuotaCard, StatusBadge } from "@/components/common"
import { Button } from "@/components/ui/button"
import type { Conversation, Profile, Workspace } from "@/lib/api"
import { shortDate } from "@/lib/format"
import { ConversationWorkflow, ImportDialog } from "./travel-workflow"

export function Dashboard({ data, profile }: { data: Workspace; profile: Profile }) {
  const [period, setPeriod] = useState("30")
  const [importing, setImporting] = useState(false)
  const [open, setOpen] = useState<Conversation | null>(null)
  const moscowDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date())
  const minDate = Date.parse(moscowDate) - (Number(period) - 1) * 86_400_000
  const within = <T extends { date: string }>(items: T[]) => items.filter((item) => Date.parse(item.date) >= minDate)
  const conversations = within(data.conversations)
  const requests = within(data.requests)
  const proposals = within(data.proposals)
  const stats = [
    { label: "Диалоги", number: conversations.length, icon: MessageSquare, color: "blue", to: "/conversations" },
    { label: "Заявки", number: requests.length, icon: ClipboardList, color: "aqua", to: "/requests" },
    { label: "Готовые КП", number: proposals.length, icon: FileText, color: "ocean", to: "/proposals" },
    { label: "На проверку", number: requests.filter((item) => item.confirmed === false).length, icon: Clock3, color: "sand", to: "/requests?status=Черновик" },
  ]

  return <>
    <PageTitle title="Обзор"
      actions={<label className="period-filter"><CalendarDays size={17} /><select aria-label="Период данных"
        value={period} onChange={(event) => setPeriod(event.target.value)}>
        <option value="30">Последние 30 дней</option><option value="7">Последние 7 дней</option><option value="1">Сегодня</option>
      </select></label>} />

    <section className="dashboard-hero">
      <div>
        <h2>Добрый день, {profile.name.split(" ")[0]}!</h2>
        <p>Добавьте переписку и проверьте заявку, которую TourMate заполнит за вас.</p>
        <Button variant="white" onClick={() => setImporting(true)}><Plus size={19} />Новая заявка</Button>
      </div>
    </section>

    <div className="stats-grid">
      {stats.map(({ label, number, icon: Icon, color, to }) => <Link className="surface stat-card" key={label} to={to}>
        <div className="stat-top"><span className={`stat-icon stat-${color}`}><Icon size={20} strokeWidth={1.75} /></span>
          <ArrowRight className="stat-arrow" size={17} /></div>
        <span className="stat-label">{label}</span><strong>{number}</strong>
      </Link>)}
    </div>

    <div className="dashboard-grid">
      <section className="surface activity-card">
        <div className="activity-header">
          <h2>Последние диалоги</h2>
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
    {importing && <ImportDialog close={() => setImporting(false)} provider={data.ai_provider} />}
    {open && <ConversationWorkflow conversation={open} provider={data.ai_provider} close={() => setOpen(null)} />}
    {data.team.length > 0 && <section className="surface panel team-preview">
      <div className="panel-title"><h2>Менеджеры агентства</h2><Link className="text-link" to="/plans">Лимиты команды <ArrowRight size={16} /></Link></div>
      <div className="team-names">{data.team.map((person, index) => <span key={person.id}><Avatar name={person.name} tone={index} />{person.name}</span>)}</div>
    </section>}
  </>
}
