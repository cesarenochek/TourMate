import { useState, useTransition, type FormEvent } from "react"
import { ArrowRight, CalendarDays, Check, ChevronDown, GitCompare, MapPin, Plus, Search, Star } from "lucide-react"
import { Link } from "react-router-dom"
import { Blank, Details, PageTitle, Working } from "@/components/common"
import { Button } from "@/components/ui/button"
import { tourPhoto, type Tour, type TripFields, type Workspace } from "@/lib/api"
import { rubles, shortDate } from "@/lib/format"

type Criteria = { destination: string; from: string; to: string; guests: string; budget: string }
type Selection = { ids: number[]; update: (ids: number[]) => void; proceed: () => void }
const emptyCriteria: Criteria = { destination: "", from: "", to: "", guests: "", budget: "" }

function tripCriteria(fields?: TripFields): Criteria {
  if (!fields) return emptyCriteria
  const guests = fields.adults === null ? "" : String(fields.adults + (fields.children?.length ?? 0))
  return {
    destination: [fields.destination, ...fields.alternative_destinations ?? []].filter(Boolean).join(" или "),
    from: fields.date_from ?? "", to: fields.date_to ?? "", guests,
    budget: fields.currency === "RUB" && fields.budget_max !== null ? String(fields.budget_max) : "",
  }
}

function matchesDestination(tour: Tour, destination: string) {
  const clean = destination.trim().toLowerCase().replaceAll("ё", "е")
  return !clean || [tour.country, tour.resort].some((value) => {
    const name = value.toLowerCase().replaceAll("ё", "е")
    return name.includes(clean) || clean.includes(name)
  })
}

function matchingReasons(tour: Tour, criteria: Criteria, fields?: TripFields) {
  const reasons = []
  if (criteria.destination && matchesDestination(tour, criteria.destination)) reasons.push("По направлению")
  if (criteria.budget && tour.price <= Number(criteria.budget)) reasons.push("В бюджете")
  if (fields?.meal_type && tour.meal.toLowerCase() === fields.meal_type.toLowerCase()) reasons.push("Подходит питание")
  if (fields?.duration && tour.nights >= fields.duration && tour.nights <= (fields.duration_max ?? fields.duration)) reasons.push("Совпадает длительность")
  return reasons
}

function TourCard({ tour, reasons, selection, show, fields }: {
  tour: Tour; fields?: TripFields; reasons: string[]; selection?: Selection; show: () => void
}) {
  const selected = selection?.ids.includes(tour.id) ?? false
  return <article className={`tour-card surface${selected ? " tour-selected" : ""}`}>
    <img className="tour-image" src={tourPhoto(tour)} alt={`Иллюстрация к туру ${tour.hotel}`} loading="lazy" />
    <div className="tour-copy">
      <p className="tour-location"><MapPin size={14} />{tour.country} · {tour.resort} · Вылет — {tour.departure_city}</p>
      <h3>{tour.hotel} <span className="tour-stars"><Star size={13} fill="currentColor" />{tour.stars}</span></h3>
      <p className="tour-dates"><CalendarDays size={14} />{shortDate(tour.date_from)} — {shortDate(tour.date_to)} · {tour.nights} ноч.</p>
      <p className="tour-meal">{tour.meal}{fields && <> · Взрослых {fields.adults} · Детей {fields.children?.length}</>}</p>
      <p className="tour-description">{tour.description}</p>
      {reasons.length > 0 && <p className="tour-reason"><Check size={15} />{reasons.join(" · ")}</p>}
      <button className="text-link start-link" type="button" onClick={show} aria-label={`Подробнее о ${tour.hotel}`}>Подробнее<ChevronDown size={14} /></button>
    </div>
    <div className="tour-action">
      <div><small>За тур</small><strong>{rubles(tour.price)}</strong></div>
      {selection && <Button variant={selected ? "outline" : "default"} aria-pressed={selected}
        aria-label={selected ? `Убрать ${tour.hotel} из КП` : `Добавить ${tour.hotel} в КП`}
        disabled={!selected && selection.ids.length >= 6} onClick={() => selection.update(
          selected ? selection.ids.filter((id) => id !== tour.id) : [...selection.ids, tour.id],
        )}>
        {selected ? <Check size={16} /> : <Plus size={16} />}{selected ? "В подборке" : "Добавить в КП"}
      </Button>}
    </div>
  </article>
}

function TourComparison({ tours, close }: { tours: Tour[]; close: () => void }) {
  const rows = [
    { label: "Курорт", value: (tour: Tour) => tour.resort },
    { label: "Категория", value: (tour: Tour) => `${tour.stars}★` },
    { label: "Даты", value: (tour: Tour) => `${shortDate(tour.date_from)} — ${shortDate(tour.date_to)}` },
    { label: "Ночей", value: (tour: Tour) => tour.nights },
    { label: "Питание", value: (tour: Tour) => tour.meal },
    { label: "Стоимость", value: (tour: Tour) => rubles(tour.price) },
  ]
  return <Details title="Сравнение туров" subtitle="Сравните выбранные варианты для предложения." close={close} wide>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Таблица сравнения">
      <table className="comparison-table"><thead><tr><th>Параметр</th>{tours.map((tour) => <th key={tour.id}>{tour.hotel}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>
          {tours.map((tour) => <td key={tour.id}>{row.value(tour)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </Details>
}

export function TourSearch({ tours, fields, selection, emptyReason, manualChecks = [] }: {
  tours: Tour[]; fields?: TripFields; selection?: Selection; emptyReason?: string | null; manualChecks?: string[]
}) {
  const [values, setValues] = useState(() => tripCriteria(fields))
  const [criteria, setCriteria] = useState(values)
  const [sort, setSort] = useState("match")
  const [meal, setMeal] = useState("")
  const [stars, setStars] = useState("")
  const [detail, setDetail] = useState<Tour>()
  const [compare, setCompare] = useState(false)
  const [pending, transition] = useTransition()
  const meals = [...new Set(tours.map((tour) => tour.meal))]
  const results = tours.filter((tour) =>
    (selection || (matchesDestination(tour, criteria.destination)
    && (!criteria.from || tour.date_from >= criteria.from)
    && (!criteria.to || tour.date_to <= criteria.to)
    && (!criteria.guests || tour.capacity >= Number(criteria.guests))
    && (!criteria.budget || tour.price <= Number(criteria.budget))))
    && (!meal || meal === tour.meal)
    && (!stars || Number(stars) === tour.stars))
  results.sort((first, second) => sort === "low" ? first.price - second.price : sort === "high" ? second.price - first.price : selection ? 0 :
    matchingReasons(second, criteria, fields).length - matchingReasons(first, criteria, fields).length || first.price - second.price)
  const selected = selection?.ids ?? []

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    transition(() => setCriteria(values))
  }

  function clear() {
    setValues(emptyCriteria)
    setCriteria(emptyCriteria)
    setMeal("")
    setStars("")
  }

  if (!tours.length && !selection) return <div className="surface"><Blank title="Подбор доступен с тарифа Pro">
    <Link to="/plans" className="text-link">Посмотреть тарифы <ArrowRight size={16} /></Link>
  </Blank></div>

  return <div className="tour-search">
    {manualChecks.length > 0 && <section className="manual-checks">
      <h3>Что проверить у туроператора</h3>
      <p>Каталог отобрал туры по доступным параметрам. Эти условия он не проверяет.</p>
      <ul>{manualChecks.map(item => <li key={item}>{item}</li>)}</ul>
    </section>}
    {!selection && <form className="search-bar surface" onSubmit={search}>
      <label className="field search-destination">Направление<input value={values.destination} placeholder="Страна или курорт"
        onChange={(event) => setValues({ ...values, destination: event.target.value })} /></label>
      <label className="field">Даты от<input type="date" value={values.from} max={values.to || undefined}
        onChange={(event) => setValues({ ...values, from: event.target.value })} /></label>
      <label className="field">Даты до<input type="date" value={values.to} min={values.from || undefined}
        onChange={(event) => setValues({ ...values, to: event.target.value })} /></label>
      <label className="field">Туристы<input type="number" step={1} min={1} max={129} placeholder="Любое" value={values.guests}
        onChange={(event) => setValues({ ...values, guests: event.target.value })} /></label>
      <label className="field">Бюджет до, ₽<input type="number" step={1} min={0} placeholder="Любой" value={values.budget}
        onChange={(event) => setValues({ ...values, budget: event.target.value })} /></label>
      <Button type="submit" disabled={pending}><Search size={17} />Найти туры</Button>
    </form>}
    <div className="tour-toolbar">
      <div aria-live="polite">{pending ? <Working>Подбираем подходящие варианты…</Working>
        : <><h2>Найдено {results.length}</h2><p className="form-hint">Тестовый каталог · цены и места у операторов не проверяются</p></>}</div>
      <div className="toolbar">
        <select className="control" aria-label="Питание" value={meal} onChange={(event) => setMeal(event.target.value)}>
          <option value="">Любое питание</option>{meals.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select className="control" aria-label="Категория отеля" value={stars} onChange={(event) => setStars(event.target.value)}>
          <option value="">Любая категория</option><option value="5">5 звёзд</option><option value="4">4 звезды</option>
        </select>
        <select className="control" aria-label="Сортировка" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="match">По соответствию</option><option value="low">Сначала дешевле</option><option value="high">Сначала дороже</option>
        </select>
      </div>
    </div>
    {results.length ? <div className="tour-results">{results.map((tour) => <TourCard key={tour.id} tour={tour} fields={fields}
      reasons={selection ? [manualChecks.length ? "Совпадает по фильтрам" : "Подходит по заявке", ...(tour.matched_preferences ?? [])] : matchingReasons(tour, criteria, fields)} selection={selection} show={() => setDetail(tour)} />)}</div>
      : <div className="surface"><Blank title="Подходящих туров не найдено">{selection && !tours.length ? <>{emptyReason} Вернитесь к параметрам, чтобы изменить условия.</>
        : <>Измените фильтры списка.<div><Button variant="outline" onClick={clear}>Сбросить фильтры</Button></div></>}</Blank></div>}
    {selection && selected.length > 0 && <div className="selection-bar" aria-live="polite">
      <strong>Выбрано {selected.length} из 6</strong>
      <div className="toolbar">
        {selected.length > 1 && <Button variant="outline" onClick={() => setCompare(true)}><GitCompare size={17} />Сравнить</Button>}
        <Button onClick={selection.proceed}>Создать КП <ArrowRight size={16} /></Button>
      </div>
    </div>}
    {compare && <TourComparison tours={selected.flatMap((id) => tours.find((tour) => tour.id === id) ?? [])} close={() => setCompare(false)} />}
    {detail && <Details title={detail.hotel} subtitle={`${detail.country} · ${detail.resort} · демонстрационный тур`} close={() => setDetail(undefined)}>
      <img className="tour-dialog-image" src={tourPhoto(detail)} alt={`Иллюстрация к туру ${detail.hotel}`} />
      <dl className="record-fields">
        <div><dt>Категория</dt><dd>{detail.stars}★</dd></div><div><dt>Стоимость</dt><dd>{rubles(detail.price)}</dd></div>
        <div><dt>Длительность</dt><dd>{detail.nights} ноч.</dd></div><div><dt>Питание</dt><dd>{detail.meal}</dd></div>
        <div><dt>Вместимость</dt><dd>До {detail.capacity} гостей</dd></div>
        <div><dt>Даты</dt><dd>{shortDate(detail.date_from)} — {shortDate(detail.date_to)}</dd></div>
      </dl>
      <p>{detail.description}</p>
    </Details>}
  </div>
}

export function Tours({ data }: { data: Workspace }) {
  return <><PageTitle title="Каталог туров" summary="В каталог можно добавлять новые туры. Сейчас варианты готовятся вручную. В дальнейшем ИИ сможет составлять их из данных туроператоров для проверки менеджером."
    actions={<Button variant="outline" asChild><Link to="/requests">Заявки <ArrowRight size={16} /></Link></Button>} />
    <TourSearch tours={data.tours} /></>
}
