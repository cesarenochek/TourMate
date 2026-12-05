import { StrictMode, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom"
import {
  Building2, ChevronRight, ClipboardList, CreditCard, FileText, LayoutDashboard,
  LogOut, Map, Menu, MessageSquare, Settings as SettingsIcon, X,
} from "lucide-react"
import { Avatar, Brand, ErrorState, Loading } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Dashboard } from "@/pages/dashboard"
import { Login } from "@/pages/login"
import { Plans, Proposals, Records, Settings, Tours } from "@/pages/workspace-pages"
import { api, ApiError, clearPrivateQueries, previewSession, type Profile, type Workspace } from "@/lib/api"
import { today } from "@/lib/format"
import "@fontsource-variable/manrope"
import "./index.css"

const primary = [
  { to: "/", label: "Обзор", icon: LayoutDashboard },
  { to: "/conversations", label: "Диалоги", icon: MessageSquare },
  { to: "/requests", label: "Заявки", icon: ClipboardList },
  { to: "/tours", label: "Подбор туров", icon: Map },
  { to: "/proposals", label: "Коммерческие предложения", icon: FileText },
]
const agency = [
  { to: "/plans", label: "Тарифы и лимиты", icon: CreditCard },
  { to: "/settings", label: "Настройки", icon: SettingsIcon },
]

function WorkspaceShell({ profile }: { profile: Profile }) {
  const location = useLocation()
  const queryClient = useQueryClient()
  const [menu, setMenu] = useState(false)
  const data = useQuery({ queryKey: ["workspace", profile.id], queryFn: () => api<Workspace>("/workspace") })
  useEffect(() => {
    if (data.error instanceof ApiError && data.error.status === 401) {
      previewSession(null)
      clearPrivateQueries(queryClient)
      queryClient.setQueryData(["me"], null)
    }
  }, [data.error, queryClient])
  const logout = useMutation({
    mutationFn: () => api("/logout", { method: "POST" }),
    onSuccess: () => {
      previewSession(null)
      clearPrivateQueries(queryClient)
      queryClient.setQueryData(["me"], null)
    },
  })
  const title = [...primary, ...agency].find((item) => item.to === location.pathname)?.label ?? "Обзор"
  const role = profile.role === "admin" ? "Руководитель" : "Менеджер"

  useEffect(() => {
    document.title = `${title} — TourMate`
  }, [title])

  useEffect(() => {
    if (!menu) return
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(false) }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [menu])

  return <div className="shell">
    {menu && <button className="menu-overlay" type="button" tabIndex={-1} aria-label="Закрыть меню" onClick={() => setMenu(false)} />}
    <aside className={`sidebar${menu ? " sidebar-open" : ""}`}>
      <div className="sidebar-brand">
        <Link to="/" onClick={() => setMenu(false)} aria-label="TourMate — обзор"><Brand /></Link>
        <Button size="icon" variant="ghost" className="mobile-close" aria-label="Закрыть меню" onClick={() => setMenu(false)}><X size={20} /></Button>
      </div>
      <div className="agency-card"><span className="agency-icon"><Building2 size={17} /></span><span>
        <b>{profile.agency.name}</b><small>Турагентство</small></span></div>
      <nav aria-label="Основное меню">
        {[{ heading: "Работа с клиентами", items: primary }, { heading: "Агентство", items: agency }].map(({ heading, items }) =>
          <div className="nav-group" key={heading}><p>{heading}</p>{items.map(({ to, label, icon: Icon }) =>
            <NavLink key={to} to={to} end={to === "/"} onClick={() => setMenu(false)}>
              <Icon size={18} strokeWidth={1.85} /><span>{label}</span>
            </NavLink>)}</div>)}
      </nav>
      <div className="sidebar-bottom">
        {logout.isError && <p className="form-error" role="alert">Выход не выполнен. Попробуйте ещё раз.</p>}
        <div className="account">
          <Avatar name={profile.name} /><span><b>{profile.name}</b><small>{role}</small></span>
          <Button size="icon" variant="ghost" aria-label="Выйти" title="Выйти" onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut size={18} />
          </Button>
        </div>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <Button size="icon" variant="ghost" className="mobile-trigger" aria-label="Открыть меню" aria-expanded={menu}
          onClick={() => setMenu(!menu)}><Menu size={23} /></Button>
        <div className="breadcrumbs"><span>Рабочее пространство</span><ChevronRight size={15} /><strong>{title}</strong></div>
        <div className="topbar-right"><span className="header-date">{today()}</span>
          {data.data && <span className={data.data.ai_provider === "openai" ? "mode-tag mode-openai" : "mode-tag"}>
            <i />{data.data.ai_provider === "openai" ? "Анализ OpenAI" : "Демо-анализ"}
          </span>}
        </div>
      </header>
      <main className="main-content">
        {data.isPending ? <Loading /> : data.isError ? <ErrorState retry={() => void data.refetch()} /> :
          <Routes>
            <Route index element={<Dashboard profile={profile} data={data.data} />} />
            <Route path="/conversations" element={<Records key="conversations" profile={profile} data={data.data} kind="conversations" />} />
            <Route path="/requests" element={<Records key="requests" profile={profile} data={data.data} kind="requests" />} />
            <Route path="/tours" element={<Tours data={data.data} />} />
            <Route path="/proposals" element={<Proposals data={data.data} />} />
            <Route path="/plans" element={<Plans data={data.data} />} />
            <Route path="/settings" element={<Settings profile={profile} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>}
      </main>
    </div>
  </div>
}

function App() {
  const profile = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<Profile>("/me")
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          previewSession(null)
          return null
        }
        throw error
      }
    },
  })

  if (profile.isPending) return <Loading />
  if (profile.isError) return <ErrorState retry={() => void profile.refetch()} />
  if (!profile.data) return <Login />
  return <WorkspaceShell key={profile.data.id} profile={profile.data} />
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
createRoot(document.getElementById("root")!).render(
  <StrictMode><QueryClientProvider client={queryClient}><BrowserRouter><App /></BrowserRouter></QueryClientProvider></StrictMode>,
)
