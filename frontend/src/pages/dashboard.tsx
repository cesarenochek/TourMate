import { useState } from "react"
import { ArrowRight, CircleCheck, ClipboardCheck, ClipboardList, FileText, MessageSquare, Plus } from "lucide-react"
import { Link } from "react-router-dom"
import { Avatar, Blank, QuotaMeter, SectionTitle, StatusBadge } from "@/components/common"
import { Button } from "@/components/ui/button"
import type { Conversation, Profile, Workspace } from "@/lib/api"
import { shortDate } from "@/lib/format"
import { ImportDialog } from "./conversations"

function ActivityRows({ items, requests = false }: { items: Conversation[]; requests?: boolean }) {
  return <div className="dashboard-rows">{items.map((item, index) => <Link className="dashboard-row"
    key={item.id} to={requests ? `/requests/${item.id}` : `/conversations?open=${item.id}`}>
    <Avatar name={item.client} tone={index} />
    <span className="row-copy"><b>{item.client}</b><span>{requests ? item.destination || "Направление уточняется" : item.message}</span></span>
    <span className="row-meta"><StatusBadge status={item.status} /><small>{shortDate(item.date)}</small></span>
    <ArrowRight size={16} aria-hidden />
  </Link>)}</div>
}

export function Dashboard({ data, profile }: { data: Workspace; profile: Profile }) {
  const [importing, setImporting] = useState(false)
  const { conversations, requests, proposals, quota } = data
  const awaiting = requests.filter((item) => item.status === "Требуется уточнение")
  const active = requests.filter((item) => !["Закрыто", "КП сформировано"].includes(item.status))
  const stats = [
    { label: "Новые диалоги", number: conversations.filter((item) => !item.request_id).length, icon: MessageSquare, to: "/conversations?status=new", tone: "blue" },
    { label: "Активные заявки", number: active.length, icon: ClipboardList, to: "/requests?status=active", tone: "aqua" },
    { label: "Требуют уточнения", number: awaiting.length, icon: ClipboardCheck, to: "/requests?status=review", tone: "sand" },
    { label: "КП сформировано", number: proposals.length, icon: FileText, to: "/proposals", tone: "green" },
  ]
  const waiting = requests.filter((item) => item.status === "На проверке")

  return <>
    <section className="welcome">
      <h1>Добрый день, {profile.name.split(" ")[0]}!</h1>
      <p>{profile.agency.name}</p>
      <Button variant="white" onClick={() => setImporting(true)}><Plus size={19} />Новый диалог</Button>
    </section>
    <div className="metric-grid" aria-label="Работа с клиентами">
      {stats.map(({ label, number, icon: Icon, to, tone }) => <Link className="metric surface" key={label} to={to}>
        <div className="metric-top"><span className={`metric-icon tone-${tone}`}><Icon size={18} /></span><ArrowRight size={15} /></div>
        <strong>{number}</strong><span>{label}</span>
      </Link>)}
    </div>
    <div className="dashboard-layout mvp-dashboard">
      <section className="surface"><SectionTitle title="Последние обращения" to="/conversations" link="Все диалоги" />
        {conversations.length > 0 ? <ActivityRows items={conversations.slice(0, 5)} />
          : <Blank title="Обращений пока нет">Импортируйте первую переписку через «Новый диалог».</Blank>}
      </section>
      <aside className="overview-aside">
        <section className="surface">
          <SectionTitle title="Требуют внимания" to="/requests?status=active" link="В работе" />
          {awaiting.length + waiting.length > 0 ? <ActivityRows items={[...awaiting, ...waiting].slice(0, 4)} requests />
            : <p className="panel-empty"><CircleCheck size={18} />Нет заявок для проверки</p>}
        </section>
        <section className="surface">
          <SectionTitle title="Остаток на месяц" to="/plans" link={'Тариф ' + quota.plan} />
          <div className="dashboard-allowance">
            <QuotaMeter label="AI-анализы" used={quota.ai_used} limit={quota.ai_limit} />
            <QuotaMeter label="Генерации КП" used={quota.pdf_used} limit={quota.pdf_limit} />
          </div>
        </section>
      </aside>
    </div>
    {importing && <ImportDialog data={data} close={() => setImporting(false)} />}
  </>
}
