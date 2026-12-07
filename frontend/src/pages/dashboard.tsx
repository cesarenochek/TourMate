import { useState } from "react"
import { ArrowRight, CalendarDays, ClipboardCheck, ClipboardList, FileText, MessageSquare, Plus } from "lucide-react"
import { Link } from "react-router-dom"
import { Avatar, Blank, PageTitle, SectionTitle, StatusBadge } from "@/components/common"
import { Button } from "@/components/ui/button"
import type { Profile, Workspace } from "@/lib/api"
import { rubles, shortDate } from "@/lib/format"
import { ImportDialog } from "./conversations"

export function Dashboard({ data, profile }: { data: Workspace; profile: Profile }) {
  const [period, setPeriod] = useState("30")
  const [importing, setImporting] = useState(false)
  const moscowDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date())
  const cutoff = Date.parse(moscowDate) - (Number(period) - 1) * 86_400_000
  const recent = <T extends { date: string }>(items: T[]) => items.filter((item) => Date.parse(item.date) >= cutoff)
  const conversations = recent(data.conversations)
  const requests = recent(data.requests)
  const proposals = recent(data.proposals)
  const drafts = requests.filter((item) => item.confirmed === false)
  const attention = requests.filter((item) => item.status === "В работе")
  const stats = [
    { label: "Диалоги", number: conversations.length, icon: MessageSquare, to: "/conversations", tone: "blue" },
    { label: "Заявки", number: requests.length, icon: ClipboardList, to: "/requests", tone: "blue" },
    { label: "На проверку", number: drafts.length, icon: ClipboardCheck, to: "/requests?status=review", tone: "sand" },
    { label: "Готовые КП", number: proposals.length, icon: FileText, to: "/proposals", tone: "green" },
  ]

  return <>
    <PageTitle title={`Добрый день, ${profile.name.split(" ")[0]}!`}
      summary="Добавьте переписку, чтобы собрать заявку и подобрать туры."
      actions={<Button onClick={() => setImporting(true)}><Plus size={19} />Новый диалог</Button>} />

    <section className="overview-section" aria-label="Показатели">
      <div className="overview-heading"><h2>Работа с клиентами</h2>
        <label className="control period-filter"><CalendarDays size={16} />
          <select aria-label="Период данных" value={period} onChange={(event) => setPeriod(event.target.value)}>
            <option value="30">Последние 30 дней</option><option value="7">Последние 7 дней</option><option value="1">Сегодня</option>
          </select>
        </label>
      </div>
      <div className="metric-grid">
        {stats.map(({ label, number, icon: Icon, to, tone }) => <Link className="metric surface" key={label} to={to}>
          <div className="metric-top"><span className={`metric-icon tone-${tone}`}><Icon size={18} strokeWidth={1.8} /></span><ArrowRight size={16} /></div>
          <strong>{number}</strong><span>{label}</span>
        </Link>)}
      </div>
    </section>

    <div className="dashboard-layout">
      <section className="surface dashboard-inbox">
        <SectionTitle title="Последние обращения" to="/conversations" link="Все диалоги" />
        {conversations.length > 0 ? <div className="dashboard-rows">
          {conversations.slice(0, 5).map((item, index) => <Link className="dashboard-row"
            to={`/conversations?open=${item.id}`} key={item.id}>
            <Avatar name={item.client} tone={index} />
            <span className="row-copy"><b>{item.client}</b><span>{item.message}</span></span>
            <span className="row-meta"><StatusBadge status={item.status} /><small>{item.source} · {shortDate(item.date)}</small></span>
          </Link>)}
        </div> : <Blank title="Обращений за этот период пока нет" />}
      </section>
      <div className="dashboard-stack">
        <section className="surface">
          <SectionTitle title="Требуют внимания" to="/requests?status=active" link="К заявкам" />
          {attention.length > 0 ? <div className="dashboard-rows">
            {attention.slice(0, 3).map((item) => <Link key={item.id} className="compact-row" to={`/requests/${item.id}`}>
              <span className="compact-icon tone-sand"><ClipboardList size={17} /></span>
              <span className="row-copy"><b>{item.client}</b><span>{item.confirmed === false ? "Проверить данные" : item.destination}</span></span>
              <ArrowRight className="row-chevron" size={16} />
            </Link>)}
          </div> : <p className="panel-empty">Все заявки за период обработаны.</p>}
        </section>
        <section className="surface">
          <SectionTitle title="Недавние КП" to="/proposals" link="Все КП" />
          {proposals.length > 0 ? <div className="dashboard-rows">
            {proposals.slice(0, 3).map((item) => <Link key={item.id} className="compact-row" to={`/proposals?open=${item.id}`}>
              <span className="compact-icon tone-blue"><FileText size={17} /></span>
              <span className="row-copy"><b>{item.title}</b><span>{item.client} · {rubles(item.price)}</span></span>
              <ArrowRight className="row-chevron" size={16} />
            </Link>)}
          </div> : <p className="panel-empty">Готовых предложений пока нет.</p>}
        </section>
      </div>
    </div>

    {importing && <ImportDialog close={() => setImporting(false)} provider={data.ai_provider} />}
  </>
}
