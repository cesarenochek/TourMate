import { useState } from "react"
import { ArrowLeft, ArrowRight, Building2, CircleHelp, CreditCard, UserRound } from "lucide-react"
import { Link } from "react-router-dom"
import { Details, PageTitle, QuotaMeter } from "@/components/common"
import { Button } from "@/components/ui/button"
import type { Profile, Workspace } from "@/lib/api"
import { formatNumber, rubles } from "@/lib/format"

const allowance = (value: number | null) => value === null ? "Индивидуально" : formatNumber(value)

export function Plans({ data }: { data: Workspace }) {
  const [packages, setPackages] = useState(false)
  return <>
    <PageTitle title="Тариф и лимиты" summary="Остаток операций за текущий месяц." />
    <section className="surface plan-overview">
      <div className="plan-intro"><span className="compact-icon tone-blue"><CreditCard size={19} /></span>
        <p className="form-hint">Текущий тариф</p><h2>{data.quota.plan}</h2><b>{rubles(data.quota.price)}<small> / месяц</small></b></div>
      <div className="plan-usage">
        <QuotaMeter label="AI-обработки" used={data.quota.ai_used} limit={data.quota.ai_limit} />
        <QuotaMeter label="Генерации КП" used={data.quota.pdf_used} limit={data.quota.pdf_limit} />
      </div>
      <div className="plan-actions"><Button onClick={() => setPackages(true)}>Дополнительные пакеты</Button></div>
    </section>
    <div className="section-space"><Link to="/plans/compare" className="text-link">Сравнение тарифов <ArrowRight size={16} /></Link></div>
    {packages && <Details title="Дополнительные пакеты" close={() => setPackages(false)}>
      <dl className="package-items"><div><dt>500 обработок переписок</dt><dd>4 900 ₽</dd></div>
        <div><dt>100 генераций предложений</dt><dd>2 900 ₽</dd></div></dl>
      <div className="feedback"><CircleHelp size={17} />Оплата пакетов пока недоступна.</div>
      <div className="form-actions"><Button onClick={() => setPackages(false)}>Понятно</Button></div>
    </Details>}
  </>
}

export function PlanComparison({ data }: { data: Workspace }) {
  return <>
    <PageTitle title="Сравнение тарифов" back={<Link className="text-link back-link" to="/plans"><ArrowLeft size={16} />К тарифу и лимитам</Link>} />
    <section className="surface directory">
      <table className="responsive-table"><thead><tr><th>Тариф</th><th>За менеджера в месяц</th><th>AI-обработки</th><th>Генерации КП</th></tr></thead>
        <tbody>{Object.entries(data.plans).map(([name, plan]) => <tr key={name}>
          <td className="table-main"><b>{name}</b></td><td data-label="В месяц">{name === "Enterprise" ? "от " : ""}{rubles(plan.price)}</td>
          <td data-label="AI-обработки">{allowance(plan.ai)}</td><td data-label="Генерации КП">{allowance(plan.pdf)}</td>
        </tr>)}</tbody></table>
    </section>
  </>
}

export function Settings({ profile, provider, showProfile = false }: { profile: Profile; provider?: Workspace["ai_provider"]; showProfile?: boolean }) {
  return <>
    <PageTitle title={showProfile ? "Профиль" : "Настройки"} summary={showProfile ? "Данные вашей учётной записи." : "Контакты и данные агентства."} />
    <div className="settings-layout">
      {showProfile ? <section className="surface panel settings-panel">
        <div className="settings-heading"><span className="compact-icon tone-blue"><UserRound size={18} /></span><h2>Учётная запись</h2></div>
        <dl className="record-fields"><div><dt>Имя</dt><dd>{profile.name}</dd></div>
          <div><dt>Электронная почта</dt><dd>{profile.email}</dd></div>
          <div><dt>Роль</dt><dd>Менеджер</dd></div>
          <div><dt>Агентство</dt><dd>{profile.agency.name}</dd></div></dl>
      </section> : <section className="surface panel settings-panel">
        <div className="settings-heading"><span className="compact-icon tone-blue"><Building2 size={18} /></span><h2>Данные агентства</h2></div>
        <dl className="record-fields"><div><dt>Название</dt><dd>{profile.agency.name}</dd></div>
          <div><dt>Электронная почта</dt><dd>{profile.agency.email}</dd></div>
          <div><dt>Телефон</dt><dd>{profile.agency.phone || "Не указан"}</dd></div></dl>
      </section>}
    </div>
    {!showProfile && <section className="surface panel section-space settings-panel">
      <h2>Анализ переписок</h2>
      <p className="form-hint">{provider === "openai" ? "Выбран OpenAI. Для проверки запустите анализ импортированного диалога." : "Для анализа задайте OPENAI_API_KEY на сервере и перезапустите приложение."}</p>
      <h2 className="section-space">Интеграции</h2>
      <p className="form-hint">Сейчас заявки ведутся в TourMate. Планируем получать переписки из мессенджеров и почты, передавать данные в CRM агентства и подключить поиск у туроператоров.</p>
    </section>}
  </>
}
