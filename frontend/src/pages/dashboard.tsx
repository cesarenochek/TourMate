import { useState } from "react"
import { ArrowRight, ClipboardCheck, ClipboardList, FileText, MessageSquare, Plus } from "lucide-react"
import { Link } from "react-router-dom"
import { Avatar, Blank, PageTitle, SectionTitle, StatusBadge } from "@/components/common"
import { Button } from "@/components/ui/button"
import type { Conversation, Profile, Workspace } from "@/lib/api"
import { shortDate } from "@/lib/format"
import { ImportDialog } from "./conversations"

function ActivityRows({ items, requests = false }: { items: Conversation[]; requests?: boolean }) {
  return <div className="dashboard-rows">{items.map((item, index) => <Link className="dashboard-row"
    key={item.id} to={requests ? `/requests/${item.id}` : `/conversations?open=${item.id}`}>
    <Avatar name={item.client} tone={index} />
    <span className="row-copy"><b>{item.client}</b><span>{item.destination || "Направление уточняется"}</span></span>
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
    { label: "Новые диалоги", number: conversations.filter((item) => !item.request_id).length, icon: MessageSquare, to: "/conversations", tone: "blue" },
    { label: "Активные заявки", number: active.length, icon: ClipboardList, to: "/requests?status=active", tone: "blue" },
    { label: "Требуют уточнения", number: awaiting.length, icon: ClipboardCheck, to: "/requests?status=review", tone: "sand" },
    { label: "КП сформировано", number: proposals.length, icon: FileText, to: "/proposals", tone: "green" },
  ]
  const remaining = (limit: number | null, used: number) => limit === null ? "индивидуально" : Math.max(0, limit - used).toLocaleString("ru-RU")

  return <>
    <PageTitle title={`Добрый день, ${profile.name.split(" ")[0]}!`} summary={profile.agency.name}
      actions={<Button onClick={() => setImporting(true)}><Plus size={19} />Новый диалог</Button>} />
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
      <section className="surface"><SectionTitle title="Требуют внимания" to="/requests" link="Все заявки" />
        {awaiting.length > 0 ? <ActivityRows items={awaiting.slice(0, 5)} requests />
          : <p className="panel-empty">Заявок на уточнение пока нет.</p>}
      </section>
    </div>
    <div className="dashboard-allowance">
      <Link className="text-link" to="/plans">Тариф {quota.plan} <ArrowRight size={15} /></Link>
      <span>Анализ переписок · {remaining(quota.ai_limit, quota.ai_used)}</span>
      <span>Генерация КП · {remaining(quota.pdf_limit, quota.pdf_used)}</span>
    </div>
    {importing && <ImportDialog close={() => setImporting(false)} />}
  </>
}
