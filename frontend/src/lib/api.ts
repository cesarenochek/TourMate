export type Profile = {
  id: number
  name: string
  email: string
  role: "admin" | "manager"
  agency: { name: string; email: string; phone: string }
}

export type Status = "Новый" | "В работе" | "Готово КП"
export type Conversation = {
  id: number
  client: string
  owner: string
  destination: string
  source: string
  status: Status
  date: string
  message: string
}
export type TravelRequest = Conversation & {
  adults: number; children: number; budget: number; departure: string; duration: string
}
export type Tour = {
  id: number; country: string; resort: string; hotel: string; stars: number;
  nights: number; meal: string; price: number; description: string
}
export type Proposal = {
  id: number; title: string; client: string; destination: string; date: string; price: number; owner: string
}
export type Quota = {
  plan: string; price: number; ai_limit: number | null; pdf_limit: number | null; ai_used: number; pdf_used: number
}
export type Workspace = {
  conversations: Conversation[]
  requests: TravelRequest[]
  tours: Tour[]
  proposals: Proposal[]
  quota: Quota
  team: { id: number; name: string; quota: Quota }[]
  plans: Record<string, { price: number; ai: number | null; pdf: number | null }>
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${url}`, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  })
  if (response.status === 204) return undefined as T
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new ApiError(response.status, typeof error?.detail === "string" ? error.detail : "Запрос не выполнен. Попробуйте ещё раз.")
  }
  return response.json()
}
