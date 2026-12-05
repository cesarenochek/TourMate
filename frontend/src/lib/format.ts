const numberFormatter = new Intl.NumberFormat("ru-RU")
const dateFormatter = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" })
const fullDateFormatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow",
})

export const formatNumber = (value: number) => numberFormatter.format(value)
export const rubles = (value: number) => `${formatNumber(value)} ₽`
export const shortDate = (value: string) => dateFormatter.format(new Date(`${value}T00:00:00Z`))
export const today = () => fullDateFormatter.format(new Date())
export const initials = (name: string) => name.split(" ").slice(0, 2).map((part) => part[0]).join("")
