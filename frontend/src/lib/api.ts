import type { QueryClient } from "@tanstack/react-query"

export type Profile = {
  id: number
  name: string
  email: string
  role: "admin" | "manager"
  is_demo: boolean
  agency: { name: string; email: string; phone: string }
}

export const statuses = ["Новый диалог", "На проверке", "Требуется уточнение", "Готова к подбору", "Туры подобраны", "КП сформировано", "Закрыто"] as const
export type Status = typeof statuses[number]
export type Conversation = {
  id: string
  client: string
  owner: string
  destination: string | null
  source: string
  status: Status
  date: string
  message: string
  request_id?: string | null
  editable?: boolean
}
export type TravelRequest = Conversation & {
  adults: number | null; children: number | null; budget: number | null; departure: string | null
  duration: string | null; confirmed?: boolean; currency?: string | null; conversation_id: string; revision: number
}
export type Tour = {
  id: number; country: string; resort: string; hotel: string; stars: number;
  nights: number; meal: string; price: number; description: string
  date_from: string; date_to: string; capacity: number; photo: string; departure_city: string; matched_preferences?: string[]
}
export type Proposal = {
  id: string; request_id: string | null; title: string; client: string; destination: string; date: string; price: number; owner: string; downloadable?: boolean
}
export type Quota = {
  plan: string; price: number; ai_limit: number | null; pdf_limit: number | null; ai_used: number; pdf_used: number
}
export type Workspace = {
  ai_provider: "unavailable" | "openai"
  conversations: Conversation[]
  requests: TravelRequest[]
  tours: Tour[]
  proposals: Proposal[]
  quota: Quota
  plans: Record<string, { price: number; ai: number | null; pdf: number | null }>
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}


export type TripFields = {
  destination: string | null; departure_city: string | null; date_from: string | null
  date_to: string | null; duration: number | null; adults: number | null; children: (number | null)[] | null
  duration_max: number | null; period_note: string | null; budget_note: string | null
  budget_min: number | null; budget_max: number | null; currency: string | null; meal_type: string | null
  hotel_preferences: string | null; vacation_type: string | null; additional_preferences: string | null
  alternative_destinations: string[] | null; hotel_category: number | null
  required_features: string[] | null; preferred_features: string[] | null; restrictions: string[] | null
}

export type TripDetail = {
  id: string; client: string; conversation_id: string; fields: TripFields
  has_messages: boolean
  manual_checks: string[]
  pending_update: { start: number; changes?: Partial<TripFields>; questions?: string[] } | null
  missing_fields: (keyof TripFields)[]; questions: string[]; provider: "mock" | "openai"
  ai_fields: TripFields | null
  confirmed: boolean; revision: number; editable: boolean; closed: boolean; search_missing: string[]
}

export function previewSession(token: string | null) {
  try {
    if (token) sessionStorage.setItem("tourmate-preview-session", token)
    else sessionStorage.removeItem("tourmate-preview-session")
  } catch {
    // The in-memory session still works if browser storage is unavailable.
  }
  activePreviewSession = token
}

let activePreviewSession: string | null = null
try {
  activePreviewSession = sessionStorage.getItem("tourmate-preview-session")
} catch {
  // Browser storage is optional.
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  if (init?.body) headers.set("Content-Type", "application/json")
  if (activePreviewSession) headers.set("X-TourMate-Session", activePreviewSession)
  const response = await fetch(`/api${url}`, { ...init, headers })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    const detail = typeof error?.detail === "string" ? error.detail : error?.detail?.[0]?.msg
    throw new ApiError(response.status, detail ?? "Запрос не выполнен. Попробуйте ещё раз.")
  }
  return response
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await request(url, init)
  if (response.status === 204) return undefined as T
  return response.json()
}

export const json = (method: "POST" | "PUT", payload: unknown): RequestInit => ({
  method, body: JSON.stringify(payload),
})

export async function proposalPdf(id: string) {
  const response = await request(`/proposals/${id}/pdf`)
  return response.blob()
}

export async function downloadPdf(id: string) {
  const blob = URL.createObjectURL(await proposalPdf(id))
  const link = document.createElement("a")
  link.href = blob
  link.download = `tourmate-${id}.pdf`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(blob), 60_000)
}

export function clearPrivateQueries(client: QueryClient) {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("tourmate-draft:")) sessionStorage.removeItem(key)
    }
  } catch {
    // Storage may be disabled in the browser.
  }
  client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== "me" && queryKey[0] !== "config" })
}

export type ConversationDetail = {
  revision: number | null
  pending_start: number | null
  messages: { text: string; author: string | null; date: string | null; role?: "клиент" | "менеджер" }[]
  request_id: string | null
  editable: boolean
  confirmed: boolean
}

export function tourPhoto(tour: Tour) {
  return `/api/tour-photos/${tour.photo}`
}
