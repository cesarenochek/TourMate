import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { Trash2 } from "lucide-react"
import { api } from "@/lib/api"
import { Details } from "./common"
import { Button } from "./ui/button"

type Props = {
  kind: "request" | "dialog"
  client: string
  conversationId: string
  requestId: string | null
  revision: number | null
  hasMessages?: boolean
  disabled?: boolean
}

export function RemoveRecord({ kind, client, conversationId, requestId, revision, hasMessages, disabled }: Props) {
  const [open, setOpen] = useState(false)
  const [removeChat, setRemoveChat] = useState(false)
  const cache = useQueryClient()
  const navigate = useNavigate()
  const isTrip = kind === "request"
  const title = isTrip ? "Удалить заявку" : "Удалить переписку"
  const remove = useMutation({
    mutationFn: () => {
      const params = new URLSearchParams()
      if (revision !== null) params.set("revision", String(revision))
      if (isTrip && removeChat) params.set("delete_conversation", "true")
      const path = isTrip ? "/requests/" + requestId : "/conversations/" + conversationId
      return api(path + "?" + params, { method: "DELETE" })
    },
    onSuccess: async () => {
      if (isTrip) {
        try {
          for (const type of ["fields", "selection"]) sessionStorage.removeItem(`tourmate-draft:${type}:${requestId}`)
        } catch { /* Storage is optional. */ }
      }
      navigate(isTrip ? "/requests" : "/conversations", { replace: true })
      cache.removeQueries({ queryKey: ["dialog", conversationId] })
      if (requestId) {
        cache.removeQueries({ queryKey: ["trip", requestId] })
        cache.removeQueries({ queryKey: ["tours", requestId] })
      }
      await cache.invalidateQueries({ queryKey: ["workspace"] })
      setOpen(false)
    },
  })
  return <>
    <Button size={isTrip ? "small" : "icon"} variant="ghost" title={title} aria-label={title} disabled={disabled}
      onClick={() => { remove.reset(); setRemoveChat(false); setOpen(true) }}>
      <Trash2 size={16} />{isTrip && title}
    </Button>
    {open && <Details title={title + "?"} subtitle={client} close={() => setOpen(false)} busy={remove.isPending}>
      <div className="form-stack">
        <p>{isTrip ? "Параметры заявки и несохранённые правки будут удалены. Ранее выпущенные КП останутся в истории."
          : requestId ? "Все сообщения и непроверенные дополнения будут удалены. Заявка и готовые КП сохранятся."
          : "Все сообщения этого диалога будут удалены."}</p>
        {isTrip && hasMessages && <label className="follow-change"><input type="checkbox" checked={removeChat}
          disabled={remove.isPending} onChange={event => setRemoveChat(event.target.checked)} />Также удалить переписку</label>}
        <p className="form-hint">Отменить это действие нельзя.</p>
        {remove.error && <p className="form-error" role="alert">{remove.error.message}</p>}
        <div className="form-actions">
          <Button variant="outline" disabled={remove.isPending} onClick={() => setOpen(false)}>Отмена</Button>
          <Button className="remove-confirm" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? "Удаление…" : removeChat ? "Удалить оба" : "Удалить"}</Button>
        </div>
      </div>
    </Details>}
  </>
}
