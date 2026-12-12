import { StrictMode, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom"
import {
  Building2, Info, ClipboardList, CreditCard, FileText, LayoutDashboard, LogOut, Menu, MessageSquare,
  PanelLeftClose, PanelLeftOpen, Settings as SettingsIcon, X,
} from "lucide-react"
import { Avatar, Brand, Details, ErrorState, Loading } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Dashboard } from "@/pages/dashboard"
import { Login } from "@/pages/login"
import { PlanComparison, Plans, Settings } from "@/pages/administration"
import { Conversations } from "@/pages/conversations"
import { Requests, RequestWorkspace } from "@/pages/requests"
import { Proposals } from "@/pages/proposals"
import { Tours } from "@/pages/tours"
import { api, ApiError, clearPrivateQueries, previewSession, type Profile, type Workspace } from "@/lib/api"
import { today } from "@/lib/format"
import "@fontsource-variable/onest"
import "@fontsource-variable/golos-text"
import "./index.css"
import "./workspace.css"

const primary = [
  { to: "/", label: "Обзор", icon: LayoutDashboard },
  { to: "/conversations", label: "Диалоги", icon: MessageSquare },
  { to: "/requests", label: "Заявки", icon: ClipboardList },
  { to: "/proposals", label: "Коммерческие предложения", icon: FileText },
]
const agency = [
  { to: "/plans", label: "Тариф и лимиты", icon: CreditCard },
  { to: "/settings", label: "Настройки", icon: SettingsIcon },
]

function readCollapsed() {
  try {
    return localStorage.getItem("tourmate-sidebar-collapsed") === "true"
  } catch {
    return false
  }
}

function WorkspaceShell({ profile }: { profile: Profile }) {
  const { pathname } = useLocation()
  const queryClient = useQueryClient()
  const [about, setAbout] = useState(false)
  const [menu, setMenu] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)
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
  const title = [...primary, ...agency, { to: "/tours", label: "Каталог туров" }, { to: "/profile", label: "Профиль" }, { to: "/plans/compare", label: "Сравнение тарифов" }]
    .find((item) => item.to === pathname)?.label ?? (pathname.startsWith("/requests/") ? "Заявка" : "Обзор")

  useEffect(() => { document.title = `${title} — TourMate` }, [title])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [pathname])
  useEffect(() => {
    if (!menu) return
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(false) }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [menu])

  function toggle() {
    const next = !collapsed
    setCollapsed(next)
    try { localStorage.setItem("tourmate-sidebar-collapsed", String(next)) } catch {
      // The control remains usable if storage is unavailable.
    }
  }

  return <div className={`shell${collapsed ? " shell-collapsed" : ""}`}>
    {menu && <button className="menu-overlay" type="button" tabIndex={-1} aria-label="Закрыть меню" onClick={() => setMenu(false)} />}
    <aside className={`sidebar${menu ? " sidebar-open" : ""}`} id="workspace-sidebar">
      <div className="sidebar-brand">
        <Link to="/" onClick={() => setMenu(false)} aria-label="TourMate — обзор"><Brand /></Link>
        <Button size="icon" variant="ghost" className="mobile-close" aria-label="Закрыть меню" onClick={() => setMenu(false)}><X size={20} /></Button>
      </div>
      <div className="agency-card" title={profile.agency.name}><span className="agency-icon"><Building2 size={17} /></span>
        <span className="sidebar-copy"><b>{profile.agency.name}</b><small>Турагентство</small></span></div>
      <nav className="nav-group" aria-label="Основное меню">
        {primary.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === "/"} title={label} aria-label={label}
          onClick={() => setMenu(false)}><Icon size={19} strokeWidth={1.8} /><span className="sidebar-copy">{label}</span></NavLink>)}
      </nav>
      <div className="sidebar-bottom">
        <nav className="nav-group" aria-label="Агентство и тарифы">
          {agency.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} title={label} aria-label={label}
            onClick={() => setMenu(false)}><Icon size={19} strokeWidth={1.8} /><span className="sidebar-copy">{label}</span></NavLink>)}
        </nav>
        {logout.isError && <p className="form-error" role="alert">Выход не выполнен.</p>}
        <div className="account">
          <NavLink to="/profile" title="Профиль" aria-label="Профиль" onClick={() => setMenu(false)}>
            <Avatar name={profile.name} /><span className="sidebar-copy"><b>{profile.name}</b><small>Менеджер</small></span>
          </NavLink>
          <Button size="icon" variant="ghost" aria-label="Выйти" title="Выйти" onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut size={18} />
          </Button>
        </div>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <div className="topbar-start">
          <Button size="icon" variant="ghost" className="desktop-toggle" aria-label={collapsed ? "Развернуть меню" : "Свернуть меню"}
            aria-controls="workspace-sidebar" aria-expanded={!collapsed} onClick={toggle}>
            {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
          </Button>
          <Button size="icon" variant="ghost" className="mobile-trigger" aria-label="Открыть меню" aria-controls="workspace-sidebar" aria-expanded={menu}
            onClick={() => setMenu(!menu)}><Menu size={21} /></Button>
          <span className="topbar-title">{title}</span>
        </div>
        <div className="topbar-right">
          <span className="header-date">{today()}</span>
          <button type="button" className="demo-info" aria-haspopup="dialog" onClick={() => setAbout(true)}>
            <Info size={16} /><span>Демонстрационная версия</span>
          </button>
        </div>
      </header>
      {about && <Details title="Демонстрационная версия" close={() => setAbout(false)}>
        <div className="demo-description">
          <Brand />
          <p>Вы в самостоятельном интерфейсе TourMate. Здесь можно разобрать переписку с помощью AI, проверить заявку и собрать PDF из предложений тестового каталога.</p>
          <h3>Как это будет работать в вашей CRM</h3>
          <p>Планируем подключить мессенджеры, почту и туристические агрегаторы. TourMate сможет получать обращения из этих каналов и передавать параметры поездки в CRM агентства. Менеджер сможет работать в привычной системе без ручного копирования данных.</p>
          <Button onClick={() => setAbout(false)}>Вернуться к работе</Button>
        </div>
      </Details>}
      <main className="main-content">
        {data.isPending ? <Loading /> : data.isError ? <ErrorState retry={() => void data.refetch()} /> :
          <Routes>
            <Route index element={<Dashboard profile={profile} data={data.data} />} />
            <Route path="/conversations" element={<Conversations data={data.data} />} />
            <Route path="/requests" element={<Requests data={data.data} />} />
            <Route path="/requests/:id" element={<RequestWorkspace profile={profile} data={data.data} />} />
            <Route path="/tours" element={<Tours data={data.data} />} />
            <Route path="/proposals" element={<Proposals data={data.data} />} />
            <Route path="/plans" element={<Plans data={data.data} />} />
            <Route path="/plans/compare" element={<PlanComparison data={data.data} />} />
            <Route path="/settings" element={<Settings profile={profile} provider={data.data.ai_provider} />} />
            <Route path="/profile" element={<Settings profile={profile} showProfile />} />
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
