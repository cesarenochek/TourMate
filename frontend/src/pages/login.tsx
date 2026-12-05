import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Eye, EyeOff } from "lucide-react"
import { Brand } from "@/components/common"
import { Button } from "@/components/ui/button"
import { api, type Profile } from "@/lib/api"

const examplePassword = "TourmateDemo!"

export function Login() {
  const queryClient = useQueryClient()
  const config = useQuery({ queryKey: ["config"], queryFn: () => api<{ demo_mode: boolean }>("/config") })
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [revealed, setRevealed] = useState(false)
  const login = useMutation({
    mutationFn: (credentials: { email: string; password: string }) =>
      api<Profile>("/login", { method: "POST", body: JSON.stringify(credentials) }),
    onSuccess: (profile) => {
      queryClient.removeQueries({ queryKey: ["workspace"] })
      queryClient.setQueryData(["me"], profile)
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    login.mutate({ email, password })
  }

  return <main className="login-page">
    <div className="login-main">
      <Brand />
      <section className="login-form">
        <h1>Вход в TourMate</h1>
        <p>Рабочее пространство турагентства</p>
        <form onSubmit={submit}>
          <label htmlFor="email">Электронная почта</label>
          <input id="email" type="email" autoComplete="username" value={email} required
            placeholder="name@example.com" onChange={(event) => setEmail(event.target.value)} />
          <label htmlFor="password">Пароль</label>
          <div className="password-field">
            <input id="password" type={revealed ? "text" : "password"} autoComplete="current-password"
              value={password} required onChange={(event) => setPassword(event.target.value)} />
            <Button size="icon" variant="ghost" onClick={() => setRevealed(!revealed)}
              aria-label={revealed ? "Скрыть пароль" : "Показать пароль"}>
              {revealed ? <EyeOff size={17} /> : <Eye size={17} />}
            </Button>
          </div>
          {login.error && <p className="form-error" role="alert">{login.error.message}</p>}
          <Button className="login-submit" type="submit" disabled={login.isPending}>
            {login.isPending ? "Входим…" : "Войти"}<ArrowRight size={17} />
          </Button>
        </form>
        {config.data?.demo_mode && <div className="demo-accounts">
          <h2>Демоаккаунты</h2>
          <Button variant="outline" onClick={() => login.mutate({ email: "manager@tourmate.test", password: examplePassword })}
            disabled={login.isPending}>Войти как менеджер</Button>
          <Button variant="outline" onClick={() => login.mutate({ email: "admin@tourmate.test", password: examplePassword })}
            disabled={login.isPending}>Войти как руководитель</Button>
        </div>}
      </section>
    </div>
    <div className="login-image" aria-hidden="true" />
  </main>
}
