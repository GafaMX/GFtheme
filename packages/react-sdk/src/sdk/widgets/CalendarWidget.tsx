import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { WidgetShell } from "./WidgetShell";
import { CloseIcon } from "./sdkIcons";
import { MonthCalendar } from "./MonthCalendar";
import { HORIZON_SEED_MAX_AGE_MS, meetingsFromHorizon, type HorizonWindows } from "./calendarHorizon";
import { CheckoutModal } from "./CheckoutModal";
import { authCopy } from "./authCopy";
import { AuthWidget, type AuthStage } from "./AuthWidget";
import { SdkBodyOverlay } from "./SdkBodyOverlay";
import { StudioLogo } from "./StudioLogo";
import type { CaptchaProvider } from "../captcha/CaptchaProvider";
import { RemoteImage, useRemoteImageEnabled } from "../images/ImagesProvider";
import { readStoredToken, subscribeToAuthChanges } from "../client/tokenStorage";
import { reservationShowsSeatMapLayout } from "../client/seatMapHint";
import { fullClassAction, isSoldOut, meetingCapacity, showsWaitlistPill } from "../client/meetingAvailability";
import { staffLabel } from "../client/staffLabel";
import { resolveSdkLocale } from "../locale";
import { availabilityLabel, calendarCopy, calendarUiCopy, formatCalendarDay } from "./calendarCopy";
import {
  buildInvitedData,
  formatSeatLabels,
  guestsHaveInvalidEmail,
  paymentOptionsForSeats,
  remapGuestsForSeats,
  selectedCreditForReservation,
  toggleSeatSelection,
  type InvitedGuest,
} from "../reservation/simultaneousSeats";
import type {
  Brand,
  CreateReservationResult,
  GafaClient,
  Location,
  Meeting,
  SeatMap,
  SeatMapObject,
  Service,
  StaffMember,
  UserCredit,
  UserReservation,
} from "../client/types";
import {
  bookedCopy,
  confirmCancelBody,
  confirmCancelSubject,
  confirmCancelTitle,
  expiredSpotsMessage,
  mergeReservationsById,
  overlayBookedMeetings,
  parseSdkLang,
  reservationBrandSlugs,
  reservationsForMeeting,
  type BookedMeeting,
  type BookedSpot,
  type SdkLang,
} from "./bookedMeeting";
import { BookedMeetingFooter, BookedSpotsSheet, CancellationStatus, type CancellationFeedback } from "./bookedMeetingUi";
import {
  applyOptimisticCancelToMeetings,
  cancelSpotsSequentially,
  dropReservationsById,
  errorCancelacionFallida,
  succeededCancelIds,
} from "./cancelBookedSpots";
import { ConfirmDialog } from "./ConfirmDialog";
import { ToastHost } from "../toast/ToastHost";
import { meetingCardHooks } from "./calendarMeetingCard";
import {
  addDays,
  daysInRange,
  fetchRangeFor,
  isToday,
  matchesTimeOfDay,
  meetingDateKey,
  parseIsoDate,
  rangeForView,
  shiftAnchor,
  skipEndedWeekDays,
  timeOfDayFor,
  todayIsoInZone,
  toIsoDate,
  type CalendarView,
  type DateRange,
  type TimeOfDay,
} from "./calendarRange";
import {
  calendarLocationSelectValue,
  compactLocationLabel,
  matchLocation,
  readCalendarLocationQueryFromWindow,
  resolveCalendarLocationId,
} from "./calendarLocationQuery";
import {
  matchServiceIdByName,
  meetingMatchesService,
  readCalendarServiceQueryFromWindow,
  resolveCalendarServiceIds,
} from "./calendarServiceQuery";
import { parseFilterFlagValue } from "../bootstrap/legacyFilterFlag";
import { FilterMultiSelect } from "./FilterMultiSelect";

export type CalendarWidgetProps = {
  client?: GafaClient;
  language?: string;
  locale?: string;
  /** Necesario solo para permitir registro dentro del flujo de reserva. */
  captcha?: CaptchaProvider;
  limit?: number;
  waitlist?: boolean;
  filters?: {
    brand?: boolean | string;
    location?: boolean | string;
    service?: boolean | string;
    staff?: boolean | string;
    room?: boolean | string;
    brandId?: number;
    locationId?: number;
    /** Nombre v1 (`filter_location=San+Jose+Insurgentes` / `filter-bq-location-default`). */
    locationName?: string;
    serviceId?: number;
    /** Nombre v1 (`filter_service=Pilates+Reformer` / `filter-bq-service-default`). */
    serviceName?: string;
    staffId?: number;
  };
  /** Vista inicial. El usuario puede cambiarla si `allowViewChange` esta activo. */
  view?: CalendarView;
  allowViewChange?: boolean;
  /**
   * Legacy: `data-bq-show-description`. La nota extra de la clase se pinta
   * siempre que la API la mande (una línea en día, `i` en semana, texto
   * completo en el popup). El atributo se acepta para no romper embeds.
   */
  showDescription?: boolean;
  /**
   * Vista semanal: pinta la nota extra como texto bajo el nombre (como en día)
   * y quita la `i`. Default off, salvo Casa Onze (`COMPANY_ID` 146) o
   * `SHOW_WEEK_MEETING_NOTES`. El runtime ya resuelve el default; esta prop
   * gana si el mount la manda.
   */
  showWeekMeetingNotes?: boolean;
  title?: string;
  description?: string;
  /** Oferta del Hub en el checkout que abre esta reserva. */
  crossSell?: unknown;
};

const calendarReservationsKey = ["calendar", "user-reservations"] as const;
const calendarMeetingsKey = ["calendar", "meetings"] as const;
const cancelReservationsKey = ["calendar", "cancel-reservations"] as const;

const BookedMeetingActions = createContext<{
  lang: SdkLang;
  locale: string;
  busy: boolean;
  onCancel(meeting: BookedMeeting, spots: BookedSpot[]): void;
  onManage(meeting: BookedMeeting): void;
} | null>(null);

type CalendarFiltersState = {
  brandSlug?: string;
  /** `null` = el usuario eligió "Todos"; no reaplicar URL / default. */
  locationId?: number | null;
  /** `null` = "Todos" a propósito. `undefined` hereda URL / default. */
  serviceIds?: number[] | null;
  staffIds?: number[] | null;
};

export function CalendarWidget({
  client,
  language,
  locale: localeProp,
  captcha,
  filters: filtersProp = {},
  limit,
  waitlist,
  view: initialView = "day",
  allowViewChange = true,
  showDescription: _showDescription = false,
  showWeekMeetingNotes = false,
  // El calendario embebido ya vive dentro del sitio del socio: no repetimos
  // "Reservas / Reserva tu lugar / ..." arriba. title/description se ignoran
  // a proposito para dejar el chrome en dos lineas compactas.
  title: _title,
  description: _description,
  crossSell,
}: CalendarWidgetProps) {
  const filters = {
    ...filtersProp,
    service: parseFilterFlagValue(filtersProp.service, true),
    staff: parseFilterFlagValue(filtersProp.staff, true),
  };
  const queryClient = useQueryClient();
  const lang = parseSdkLang(language);
  const locale = resolveSdkLocale(localeProp ?? language, lang);
  const copy = bookedCopy[lang];
  const ui = calendarUiCopy[lang];
  const serviceQuery = readCalendarServiceQueryFromWindow();
  const serviceFallbackId = serviceQuery.serviceId ?? filters.serviceId;
  const serviceFallbackName = serviceQuery.serviceName ?? filters.serviceName;
  const locationQuery = readCalendarLocationQueryFromWindow();
  const locationFallbackQuery =
    locationQuery.locationId != null || locationQuery.locationName
      ? locationQuery
      : { locationId: filters.locationId, locationName: filters.locationName };

  const [selectedFilters, setSelectedFilters] = useState<CalendarFiltersState>(() => ({
    serviceIds: serviceFallbackId != null ? [serviceFallbackId] : undefined,
  }));
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [session, setSession] = useState(readStoredToken);
  const tokenRef = useRef(session);
  const authRevision = useRef(0);
  const hasToken = Boolean(session);
  const [manageMeeting, setManageMeeting] = useState<BookedMeeting | null>(null);
  const [pendingCancel, setPendingCancel] = useState<{
    meeting: BookedMeeting;
    spots: BookedSpot[];
    bulk: boolean;
    expired?: string;
  } | null>(null);
  const [cancelFeedback, setCancelFeedback] = useState<(CancellationFeedback & { meetingId: number }) | null>(null);
  const dateButtonRef = useRef<HTMLButtonElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [selectedView, setView] = useState<CalendarView>();
  const view = selectedView ?? (allowViewChange && narrow ? "day" : initialView);

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!allowViewChange || selectedView || !toolbar) return;
    const measure = () => {
      const width = toolbar.getBoundingClientRect().width || window.innerWidth;
      setNarrow(width < 600);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [allowViewChange, selectedView]);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>("all");
  const [anchorIso, setAnchorIso] = useState(() => toIsoDate(new Date()));

  const anchor = useMemo(() => parseIsoDate(anchorIso), [anchorIso]);

  useEffect(() => {
    setCancelFeedback(null);
  }, [anchorIso, view]);

  const brandsQuery = useQuery({
    queryKey: ["calendar", "brands"],
    queryFn: async () => (client ? client.listBrands() : demoBrands()),
  });

  // Login/logout desde cualquier otro widget: lo que ve el calendario depende
  // de la sesion (mapa, creditos), asi que su cache se tira aqui. El estado de
  // sesion en si lo resuelve `ReservationFlow` al abrir una clase.
  useEffect(() => {
    return subscribeToAuthChanges(() => {
      const token = readStoredToken();
      if (token === tokenRef.current) return;
      tokenRef.current = token;
      authRevision.current += 1;
      setSession(token);
      setManageMeeting(null);
      setPendingCancel(null);
      setCancelFeedback(null);
      void queryClient.cancelQueries({ queryKey: calendarReservationsKey });
      queryClient.setQueriesData({ queryKey: calendarReservationsKey }, []);
      void queryClient.invalidateQueries({ queryKey: calendarReservationsKey });
      void queryClient.invalidateQueries({ queryKey: calendarMeetingsKey });
      // Importante REMOVE y no solo invalidate: un getProfile() previo que
      // devolvio `null` (sin token / 401) queda cacheado como success+null.
      // Tras un login fresco, ese null cacheado disparaba "sesion muerta" y
      // borraba el token recien guardado antes de que el refetch terminara.
      queryClient.removeQueries({ queryKey: ["calendar", "session"] });
      queryClient.invalidateQueries({ queryKey: ["calendar", "reservation-context"] });
      queryClient.invalidateQueries({ queryKey: ["calendar", "user-credits"] });
    });
  }, [queryClient]);

  const activeBrand = useMemo(
    () => findActiveBrand(brandsQuery.data ?? [], selectedFilters.brandSlug, filters.brandId),
    [brandsQuery.data, filters.brandId, selectedFilters.brandSlug],
  );

  const brandSlugs = (brandsQuery.data ?? []).map((brand) => brand.slug).join(",");
  const reservationSlugs = reservationBrandSlugs(brandsQuery.data ?? [], selectedFilters.brandSlug, filters.brandId);
  const reservationsQuery = useQuery({
    queryKey: [...calendarReservationsKey, reservationSlugs],
    queryFn: async () => {
      if (!client || !readStoredToken()) return [];
      const batches = await Promise.all(reservationSlugs.map((slug) => client.listUserReservations(slug, "future")));
      return mergeReservationsById(batches);
    },
    enabled: Boolean(client && hasToken && reservationSlugs.length),
  });

  const ownReservations = useMemo(() => {
    if (!hasToken || !reservationsQuery.data) return undefined;
    const brandTimeZones = new Map(brandsQuery.data?.map((brand) => [brand.slug, brand.timeZone]));
    return reservationsQuery.data.map((reservation) => {
      const timezone = reservation.timezone?.trim() || brandTimeZones.get(reservation.brandSlug);
      return timezone === reservation.timezone ? reservation : { ...reservation, timezone };
    });
  }, [brandsQuery.data, hasToken, reservationsQuery.data]);
  const [bookingClock, setBookingClock] = useState(0);
  useEffect(() => {
    if (!ownReservations?.length) return;
    const timer = window.setInterval(() => setBookingClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [ownReservations?.length]);


  // Una compania puede tener varias marcas (Fitspin tiene fitspin y
  // fitspin-cancun): las sedes se juntan de TODAS, como hace el theme legacy.
  // Si el sitio fija filters.brandId, solo esa marca.
  const locationsQuery = useQuery({
    enabled: (brandsQuery.data ?? []).length > 0 || !client,
    queryKey: ["calendar", "locations", brandSlugs, filters.brandId ?? null, selectedFilters.brandSlug ?? null],
    queryFn: async () => {
      if (!client) return demoLocations();

      let brands = brandsQuery.data ?? [];
      if (selectedFilters.brandSlug) brands = brands.filter((brand) => brand.slug === selectedFilters.brandSlug);
      else if (filters.brandId) brands = brands.filter((brand) => brand.id === filters.brandId);

      const perBrand = await Promise.all(brands.map((brand) => client.listLocations(brand.slug)));
      return perBrand.flat();
    },
  });

  // Igual que el calendar legacy: el selector NO lista el catalogo de sedes,
  // solo las que realmente publican meetings en su horizonte (calendar_days).
  // Guardamos tambien esos meetings: sirven para saltar al primer dia con
  // cupo cuando "hoy" ya no tiene disponibilidad.
  const bookableLocationsKey = [
    "calendar",
    "bookable-locations",
    brandSlugs,
    filters.brandId ?? null,
    selectedFilters.brandSlug ?? null,
    (locationsQuery.data ?? []).map((location) => location.id).join(","),
  ];
  const bookableLocationsQuery = useQuery({
    enabled: (locationsQuery.data?.length ?? 0) > 0 || !client,
    queryKey: bookableLocationsKey,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<BookableLocationsResult> => {
      const all = locationsQuery.data ?? [];
      if (!client) {
        return {
          locations: all,
          horizonMeetings: demoMeetings({ from: toIsoDate(new Date()), to: toIsoDate(new Date()) }),
          windows: {},
        };
      }

      const today = new Date();
      // Día anterior: clases madrugadoras de Europa se guardan el día previo
      // en la TZ del API (México). Ver fetchRangeFor.
      const from = toIsoDate(addDays(today, -1));
      const windows: HorizonWindows = {};
      const checks = await Promise.all(
        all.map(async (location) => {
          const horizonDays = Math.max(1, location.calendarDays ?? 30);
          // end exclusivo: today + N cubre N dias de horarios publicados.
          const to = toIsoDate(addDays(today, horizonDays));
          const meetings = await client.listMeetings({ locationId: location.id, from, to });
          windows[Number(location.id)] = { from, to };
          return { location, meetings };
        }),
      );
      const withMeetings = checks.filter((entry) => entry.meetings.length > 0);
      const byId = new Map<string | number, Meeting>();
      for (const entry of withMeetings) {
        for (const meeting of entry.meetings) byId.set(meeting.id, meeting);
      }
      return {
        locations: withMeetings.map((entry) => entry.location),
        horizonMeetings: [...byId.values()],
        windows,
      };
    },
  });

  const bookableLocations = bookableLocationsQuery.data?.locations ?? [];
  const catalogLocations = locationsQuery.data ?? [];
  const horizonMeetings = bookableLocationsQuery.data?.horizonMeetings ?? [];
  const matchedFallbackLocation = useMemo(
    () =>
      matchLocation(locationFallbackQuery, bookableLocations) ??
      matchLocation(locationFallbackQuery, catalogLocations),
    [
      bookableLocations,
      catalogLocations,
      locationFallbackQuery.locationId,
      locationFallbackQuery.locationName,
    ],
  );

  // Homónimas entre marcas (mismo nombre, distinto id): una sola opción; al
  // elegirla se piden meetings de todos los ids bookable con ese nombre.
  const locationsByName = useMemo(() => {
    const map = new Map<string, Location[]>();
    for (const location of bookableLocations) {
      const key = locationNameKey(location.name);
      map.set(key, [...(map.get(key) ?? []), location]);
    }
    return map;
  }, [bookableLocations]);

  const locations = useMemo(() => {
    const seen = new Set<string>();
    const unique: Location[] = [];
    const source = [...bookableLocations];
    if (
      matchedFallbackLocation &&
      !source.some((location) => Number(location.id) === Number(matchedFallbackLocation.id))
    ) {
      source.push(matchedFallbackLocation);
    }
    for (const location of source) {
      const key = locationNameKey(location.name);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(location);
    }
    return unique;
  }, [bookableLocations, matchedFallbackLocation]);

  // Marcas que aparecen en sedes con clases: no ofrecer un filtro muerto.
  const bookableBrands = useMemo(() => {
    const slugs = new Set(bookableLocations.map((location) => location.brandSlug).filter(Boolean) as string[]);
    if (slugs.size === 0) return brandsQuery.data ?? [];
    return (brandsQuery.data ?? []).filter((brand) => slugs.has(brand.slug));
  }, [bookableLocations, brandsQuery.data]);

  // URL (?location=200 / ?filter_location=Nombre) y filter-bq-location-default
  // arrancan el select en esa sede. Si el usuario elige "Todos" (null) no se
  // vuelve a aplicar ese default. El id efectivo sale del match contra el
  // catálogo (nombre v1 o id), no se escribe en state al montar: si se
  // sembrara y el bookable tardara, el efecto de abajo lo volvía a Todos.
  const locationFallbackId = matchedFallbackLocation?.id;
  const selectedLocationId = resolveCalendarLocationId(selectedFilters.locationId, locationFallbackId);
  const showAllLocations = selectedLocationId == null;

  const activeLocation = useMemo(() => {
    if (showAllLocations) return undefined;
    const match =
      matchLocation({ locationId: selectedLocationId }, bookableLocations) ??
      matchLocation({ locationId: selectedLocationId }, locations) ??
      matchLocation({ locationId: selectedLocationId }, catalogLocations) ??
      matchedFallbackLocation;
    if (!match) return undefined;
    // El <select> solo tiene el representante (primer id) de cada nombre.
    return locations.find((location) => locationNameKey(location.name) === locationNameKey(match.name)) ?? match;
  }, [
    bookableLocations,
    catalogLocations,
    locations,
    matchedFallbackLocation,
    selectedLocationId,
    showAllLocations,
  ]);

  const locationSelectValue =
    selectedFilters.locationId === null
      ? ""
      : activeLocation
        ? String(activeLocation.id)
        : calendarLocationSelectValue(selectedFilters.locationId, locationFallbackId);

  const activeLocationGroup = useMemo(() => {
    if (showAllLocations) return bookableLocations;
    if (!activeLocation) return [];
    return locationsByName.get(locationNameKey(activeLocation.name)) ?? [activeLocation];
  }, [activeLocation, bookableLocations, locationsByName, showAllLocations]);

  const activeLocationIdSet = useMemo(
    () => new Set(activeLocationGroup.map((location) => location.id)),
    [activeLocationGroup],
  );

  // Hoy en la TZ de la marca (Fitspin CDMX, Bunker, Madrid…). Sin esto el
  // navegador en Europa pinta martes mientras la sede sigue en lunes, o al
  // revés: un lunes ya cerrado sigue en la semana.
  const brandTimeZone = useMemo(() => {
    if (activeBrand?.timeZone) return activeBrand.timeZone;
    return horizonMeetings.find((meeting) => meeting.timezone)?.timezone;
  }, [activeBrand?.timeZone, horizonMeetings]);
  const todayIso = todayIsoInZone(new Date(), brandTimeZone);

  const range = useMemo(() => {
    const base = rangeForView(anchor, view, new Date(), brandTimeZone);
    if (view !== "week") return base;
    return skipEndedWeekDays(base, (iso) => weekDayHasEnded(iso, todayIso, horizonMeetings, activeLocationIdSet));
  }, [activeLocationIdSet, anchor, brandTimeZone, horizonMeetings, todayIso, view]);

  // Si el usuario eligió una sede que ya no está en el select, volver a
  // "Todos". No toca el default de la URL (selectedFilters.locationId
  // undefined): ese se resuelve por match y no se siembra en state.
  useEffect(() => {
    if (!bookableLocationsQuery.isSuccess) return;
    const selectedId = selectedFilters.locationId;
    if (selectedId == null) return;
    const stillThere = locations.some((location) => Number(location.id) === Number(selectedId));
    if (!stillThere) {
      setSelectedFilters((current) => ({ ...current, locationId: null }));
    }
  }, [bookableLocationsQuery.isSuccess, locations, selectedFilters.locationId]);

  const locationGroupIds = activeLocationGroup.map((location) => location.id).join(",");

  function meetingsQueryOptions(target: DateRange) {
    const fetchRange = fetchRangeFor(target);
    return {
      queryKey: ["calendar", "meetings", locationGroupIds, fetchRange.from, fetchRange.to],
      queryFn: async () => {
        if (!client) return demoMeetings(target);
        // Primera carga de esta ventana: si el horizonte (recien traido) ya la
        // cubre se reutiliza en vez de repetir el request. Una ventana que ya
        // tuvo datos (invalidacion tras reservar/cancelar, refetch) SIEMPRE va
        // al API: los cupos cambian.
        const queryKey = ["calendar", "meetings", locationGroupIds, fetchRange.from, fetchRange.to];
        if (queryClient.getQueryState(queryKey)?.data === undefined) {
          const horizonState = queryClient.getQueryState<BookableLocationsResult>(bookableLocationsKey);
          const horizon = horizonState?.data;
          if (horizon && Date.now() - horizonState.dataUpdatedAt < HORIZON_SEED_MAX_AGE_MS) {
            const seeded = meetingsFromHorizon({
              horizonMeetings: horizon.horizonMeetings,
              windows: horizon.windows,
              locationIds: activeLocationGroup.map((location) => location.id),
              fetchRange,
              dayOf: meetingDayIso,
            });
            if (seeded) {
              return seeded.sort((a, b) => getMeetingStart(a).localeCompare(getMeetingStart(b)));
            }
          }
        }
        const batches = await Promise.all(
          activeLocationGroup.map((location) =>
            client.listMeetings({ locationId: location.id, from: fetchRange.from, to: fetchRange.to }),
          ),
        );
        const byId = new Map<string | number, Meeting>();
        for (const batch of batches) {
          for (const meeting of batch) byId.set(meeting.id, meeting);
        }
        return [...byId.values()].sort((a, b) => getMeetingStart(a).localeCompare(getMeetingStart(b)));
      },
    };
  }

  const meetingsQuery = useQuery({
    ...meetingsQueryOptions(range),
    // Se espera al sondeo de sedes (horizonte): casi siempre ya trae esta
    // ventana y ahorra dos requests a /meetings. Mientras tanto la pantalla ya
    // muestra "cargando" (`discoveringLocations`). Si el sondeo falla, se pide normal.
    enabled: (activeLocationGroup.length > 0 || !client) && (!client || bookableLocationsQuery.isFetched),
    // Los horarios de una semana ya vista no cambian de un minuto a otro; mantenerlos
    // en cache es lo que hace que ir y volver entre semanas sea instantaneo.
    staleTime: 2 * 60 * 1000,
    placeholderData: (previous) => previous,
  });

  // La ventana siguiente se trae en segundo plano: cuando el usuario pulsa
  // "siguiente" casi siempre ya esta en cache y el cambio se siente inmediato.
  useEffect(() => {
    if (!client || !locationGroupIds || !bookableLocationsQuery.isFetched) return;

    const next = rangeForView(shiftAnchor(anchor, view, 1), view, new Date(), brandTimeZone);
    const previous = rangeForView(shiftAnchor(anchor, view, -1), view, new Date(), brandTimeZone);
    const today = todayIso;

    [next, previous]
      .filter((target) => target.to >= today)
      .forEach((target) => {
        queryClient.prefetchQuery({ ...meetingsQueryOptions(target), staleTime: 2 * 60 * 1000 });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, brandTimeZone, view, locationGroupIds, client, queryClient, activeLocationGroup, todayIso, bookableLocationsQuery.isFetched]);

  // Las opciones de los filtros salen de las clases ya cargadas, no del catalogo
  // completo de la marca: asi nunca se ofrece un servicio o un coach que no tiene
  // clases en la ventana visible (elegirlo solo podia dar "sin resultados"), y de
  // paso sobran dos llamadas a la API.
  const serviceOptions = useMemo(() => {
    const names = new Map<number, string>();
    (meetingsQuery.data ?? []).forEach((meeting) => {
      const id = meeting.service?.id ?? meeting.serviceId;
      const name = meeting.service?.name ?? meeting.serviceName;
      if (id && name) names.set(Number(id), name);
    });
    return [...names.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [meetingsQuery.data]);

  // URL (?service=12 / ?filter_service=Pilates+Reformer) y
  // filter-bq-service-default arrancan el select. "Todos" (null) no se reaplica.
  const selectedServiceIds = resolveCalendarServiceIds(
    selectedFilters.serviceIds,
    serviceFallbackId ?? matchServiceIdByName(serviceFallbackName, serviceOptions),
  );
  const selectedServiceName =
    selectedFilters.serviceIds === null || selectedServiceIds.length > 0 ? undefined : serviceFallbackName;
  const selectedStaffIds =
    selectedFilters.staffIds === null
      ? []
      : (selectedFilters.staffIds ?? (filters.staffId != null ? [filters.staffId] : []));

  const bookedMeetings = useMemo(() => overlayBookedMeetings(
    meetingsQuery.data ?? [], ownReservations, Math.max(bookingClock, Date.now()),
  ), [meetingsQuery.data, ownReservations, bookingClock]);

  const visibleMeetings = useMemo(() => {
    const meetings = applyLocalMeetingFilters(bookedMeetings, {
      serviceIds: selectedServiceIds,
      serviceName: selectedServiceName,
      staffIds: selectedStaffIds,
    }).filter((meeting) => matchesTimeOfDay(getMeetingStart(meeting), timeOfDay, meeting.timezone));

    const sorted = meetings.map((meeting) => ({ ...meeting, legacyWaitlist: waitlist })).sort((a, b) => getMeetingStart(a).localeCompare(getMeetingStart(b)));
    return limit ? sorted.slice(0, limit) : sorted;
  }, [limit, waitlist, bookedMeetings, selectedServiceIds, selectedServiceName, selectedStaffIds, timeOfDay]);

  const staffOptions = useMemo(() => {
    const byId = new Map<number, { id: number; name: string; photoUrl?: string }>();
    (meetingsQuery.data ?? []).forEach((meeting) => {
      const id = meeting.staff?.id ?? meeting.staffId;
      if (!id) return;
      const key = Number(id);
      const existing = byId.get(key);
      byId.set(key, {
        id: key,
        name: getStaffName(meeting, lang),
        photoUrl: meeting.staff?.photoUrl || existing?.photoUrl,
      });
    });
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [meetingsQuery.data]);

  // Franjas con clases en la ventana cargada: no mostrar "Noche" si no hay ninguna.
  const timeOfDayOptions = useMemo(() => {
    const present = new Set<Exclude<TimeOfDay, "all">>();
    (meetingsQuery.data ?? []).forEach((meeting) => {
      const slot = timeOfDayFor(getMeetingStart(meeting), meeting.timezone);
      if (slot) present.add(slot);
    });
    return present;
  }, [meetingsQuery.data]);

  useEffect(() => {
    if (timeOfDay === "all") return;
    if (!timeOfDayOptions.has(timeOfDay)) setTimeOfDay("all");
  }, [timeOfDay, timeOfDayOptions]);

  const hasActiveFilters = selectedServiceIds.length > 0 || selectedStaffIds.length > 0 || timeOfDay !== "all";

  function clearFilters() {
    setSelectedFilters((current) => ({ ...current, serviceIds: null, staffIds: null }));
    setTimeOfDay("all");
  }

  // Limites de navegacion: hacia atras no tiene sentido ir antes de hoy (solo
  // habria clases finalizadas) y hacia adelante la sede solo publica horarios
  // hasta su horizonte (calendar_days). Fuera de eso, la flecha se deshabilita
  // en vez de llevar a una semana vacia.
  const didNavigateRef = useRef(false);
  const alignedToBrandTodayRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (anchorIso < todayIso) {
      setAnchorIso(todayIso);
      return;
    }
    // Una vez por "hoy" de la marca: si el reloj del navegador iba adelantado,
    // bajamos el ancla para que skipEnded pueda esconder el lunes Finalizada.
    // No se repite, para no pelear con el auto-salto de la vista día.
    if (alignedToBrandTodayRef.current === todayIso) return;
    alignedToBrandTodayRef.current = todayIso;
    if (!didNavigateRef.current && anchorIso !== todayIso) setAnchorIso(todayIso);
  }, [anchorIso, todayIso]);
  const horizonDays = useMemo(() => {
    if (activeLocation?.calendarDays != null) return Math.max(1, activeLocation.calendarDays);
    const fromBookable = bookableLocations
      .map((location) => location.calendarDays)
      .filter((value): value is number => typeof value === "number" && value > 0);
    return Math.max(1, ...(fromBookable.length ? fromBookable : [30]));
  }, [activeLocation?.calendarDays, bookableLocations]);
  const horizonIso = useMemo(
    () => toIsoDate(addDays(parseIsoDate(todayIso), horizonDays - 1)),
    [horizonDays, todayIso],
  );
  const canGoPrev =
    view === "week"
      ? toIsoDate(shiftAnchor(anchor, view, -1)) >= todayIso
      : rangeForView(shiftAnchor(anchor, view, -1), view, new Date(), brandTimeZone).to >= todayIso;
  const canGoNext = rangeForView(shiftAnchor(anchor, view, 1), view, new Date(), brandTimeZone).from <= horizonIso;

  // Dias del horizonte que SI tienen clases reservables para la seleccion
  // actual de sede: alimenta el salto automatico y el date-picker.
  const bookableDays = useMemo(() => {
    const days = new Set<string>();
    for (const meeting of horizonMeetings) {
      if (meeting.passed) continue;
      if (activeLocationIdSet.size > 0) {
        const locationId = meeting.location?.id;
        if (locationId == null || !activeLocationIdSet.has(locationId)) continue;
      }
      const day = meetingDayIso(meeting);
      if (day && day >= todayIso) days.add(day);
    }
    return days;
  }, [activeLocationIdSet, horizonMeetings, todayIso]);

  const firstBookableDayIso = useMemo(() => [...bookableDays].sort()[0] ?? null, [bookableDays]);

  // Si el dia anclado no tiene cupo (hoy ya finalizado, o sede sin horarios
  // ese dia), salta al primer dia con disponibilidad. Las flechas desactivan
  // este auto-salto para no pelearse con la navegacion manual.
  const allowAutoSkipRef = useRef(true);
  useEffect(() => {
    if (view !== "day") return;
    if (!bookableLocationsQuery.isSuccess) return;
    if (!allowAutoSkipRef.current) return;
    if (!firstBookableDayIso) return;

    if (dayHasBookableMeetings(horizonMeetings, activeLocationIdSet, anchorIso)) {
      allowAutoSkipRef.current = false;
      return;
    }

    if (firstBookableDayIso !== anchorIso) {
      setAnchorIso(firstBookableDayIso);
    }
    allowAutoSkipRef.current = false;
  }, [
    activeLocationIdSet,
    anchorIso,
    bookableLocationsQuery.isSuccess,
    firstBookableDayIso,
    horizonMeetings,
    view,
  ]);

  const days = useMemo(() => daysInRange(range), [range]);

  // Vista semana: la primera columna ya es el día de consulta. El scroll
  // solo se usa si hoy no tiene cupo y hay que encuadrar el primer día
  // reservable. Una vez por ventana; si el usuario scrollea, no se pelea.
  const weekGridRef = useRef<HTMLDivElement>(null);
  const weekScrolledKeyRef = useRef<string | undefined>(undefined);
  // "Hoy" fuerza el re-encuadre aunque la semana visible no cambie.
  const [todayTick, setTodayTick] = useState(0);
  const meetingsByIsoDay = useMemo(() => {
    const groups = new Map<string, Meeting[]>();
    visibleMeetings.forEach((meeting) => {
      const key = meetingDayIso(meeting);
      if (!key) return;
      groups.set(key, [...(groups.get(key) ?? []), meeting]);
    });
    return groups;
  }, [visibleMeetings]);

  useEffect(() => {
    if (view !== "week") return;
    const grid = weekGridRef.current;
    if (!grid || visibleMeetings.length === 0) return;

    const key = `${range.from}:${range.to}`;
    if (weekScrolledKeyRef.current === key) return;

    const targetIso = days
      .map((day) => toIsoDate(day))
      .find((iso) => iso >= todayIso && (meetingsByIsoDay.get(iso) ?? []).some((meeting) => !meeting.passed));
    if (!targetIso) return;

    const column = grid.querySelector<HTMLElement>(`[data-iso="${targetIso}"]`);
    if (!column) return;

    weekScrolledKeyRef.current = key;
    grid.scrollLeft = column.getBoundingClientRect().left - grid.getBoundingClientRect().left + grid.scrollLeft;
  }, [days, meetingsByIsoDay, range.from, range.to, todayIso, todayTick, view, visibleMeetings.length]);

  // En v5 un query deshabilitado no marca isLoading: hay que esperar a que el
  // probe de sedes bookable termine (o falle) antes de pintar el calendario.
  const discoveringLocations =
    locationsQuery.isLoading ||
    bookableLocationsQuery.isLoading ||
    (Boolean(client) && locationsQuery.isSuccess && !bookableLocationsQuery.isFetched);
  const isLoading = discoveringLocations || (activeLocationGroup.length > 0 && meetingsQuery.isLoading);
  const isRefreshing = meetingsQuery.isFetching && !meetingsQuery.isLoading;
  // Al cambiar de semana el placeholder es la ventana anterior: los dias nuevos
  // salen vacios y parecia "Sin clases" mientras aun cargaba.
  const isUpdating =
    isRefreshing || (meetingsQuery.isFetching && Boolean(meetingsQuery.isPlaceholderData));
  const hasError =
    brandsQuery.isError || locationsQuery.isError || bookableLocationsQuery.isError || meetingsQuery.isError;

  /** Clic en una clase: el flujo completo (detalle, login y compra) vive en `ReservationFlow`. */
  function openMeeting(meeting: Meeting) {
    setSelectedMeeting(meeting);
  }

  const cancellationBusy = useIsMutating({ mutationKey: cancelReservationsKey }) > 0;
  const cancelMutation = useMutation({
    mutationKey: cancelReservationsKey,
    mutationFn: async ({ spots }: NonNullable<typeof pendingCancel>) => {
      const token = tokenRef.current;
      const revision = authRevision.current;
      return cancelSpotsSequentially((slug, id) => {
        if (!client || !token || revision !== authRevision.current || token !== readStoredToken()) return Promise.reject(new Error());
        return client.cancelReservation(slug, id);
      }, spots);
    },
    onMutate: async ({ meeting, spots }) => {
      const revision = authRevision.current;
      const ids = new Set(spots.map((spot) => spot.id));
      await Promise.all([
        queryClient.cancelQueries({ queryKey: calendarReservationsKey }),
        queryClient.cancelQueries({ queryKey: calendarMeetingsKey }),
      ]);
      if (!tokenRef.current || revision !== authRevision.current) throw new Error();
      const reservations = queryClient.getQueriesData<UserReservation[]>({ queryKey: calendarReservationsKey });
      const meetings = queryClient.getQueriesData<Meeting[]>({ queryKey: calendarMeetingsKey });
      queryClient.setQueriesData<UserReservation[]>({ queryKey: calendarReservationsKey }, (data) =>
        dropReservationsById(data, ids));
      function updateMeetings(data: Meeting[] | undefined, removed: ReadonlySet<number>) {
        return applyOptimisticCancelToMeetings(data?.map<BookedMeeting>((item) =>
          item.id === meeting.id ? { ...item, bookedSpots: meeting.bookedSpots } : item,
        ), removed)?.map(({ bookedSpots: _bookedSpots, ...item }) => item);
      }
      queryClient.setQueriesData<Meeting[]>({ queryKey: calendarMeetingsKey }, (data) => updateMeetings(data, ids));
      return { revision, reservations, meetings, updateMeetings, ids };
    },
    onError: (error, { meeting, expired }, context) => {
      if (!context || context.revision !== authRevision.current) {
        queueMicrotask(() => cancelMutation.reset());
        return;
      }
      const succeeded = succeededCancelIds(error);
      const failed = new Set([...context.ids].filter((id) => !succeeded.has(id)));
      for (const [key, data] of context.reservations) {
        const restore = data?.filter((item) => failed.has(item.id));
        if (!restore?.length) continue;
        queryClient.setQueryData<UserReservation[]>(key, (current) => mergeReservationsById([current ?? [], restore]));
      }
      for (const [key, data] of context.meetings) {
        const restored = context.updateMeetings(data, succeeded)?.find((item) => item.id === meeting.id);
        if (!restored) continue;
        queryClient.setQueryData<Meeting[]>(key, (current) =>
          current?.map((item) => item.id === meeting.id ? restored : item));
      }
      setPendingCancel(null);
      const success = succeeded.size ? (succeeded.size > 1 ? copy.successMultiple : copy.successSingle) : "";
      setCancelFeedback({
        meetingId: meeting.id,
        tone: "error",
        message: [success, errorCancelacionFallida(error, lang), expired].filter(Boolean).join(" "),
      });
      queueMicrotask(() => cancelMutation.reset());
    },
    onSuccess: (_, { meeting, spots, expired }, context) => {
      if (context?.revision !== authRevision.current) return;
      setPendingCancel(null);
      if (meeting.bookedSpots?.length === spots.length) setManageMeeting(null);
      const success = spots.length > 1 ? copy.successMultiple : copy.successSingle;
      setCancelFeedback({
        meetingId: meeting.id,
        tone: "success",
        message: expired ? `${success} ${expired}` : success,
      });
    },
    onSettled: (_, error, __, context) => {
      if (context?.revision !== authRevision.current) return;
      void queryClient.invalidateQueries({ queryKey: calendarReservationsKey });
      if (!error || succeededCancelIds(error).size) {
        void queryClient.invalidateQueries({ queryKey: calendarMeetingsKey });
        void queryClient.invalidateQueries({ queryKey: ["calendar", "user-credits"] });
        void queryClient.invalidateQueries({ queryKey: ["profile"] });
      }
    },
  });

  function currentSpots(meeting: BookedMeeting): BookedSpot[] {
    const listed = bookedMeetings.find(({ id }) => id === meeting.id)?.bookedSpots ?? [];
    return reservationsForMeeting(ownReservations ?? [], meeting).filter(({ id }) => listed.some((spot) => spot.id === id));
  }

  function openBookedSpots(meeting: BookedMeeting) {
    setCancelFeedback(null);
    setManageMeeting(meeting);
  }

  function startCancellation(meeting: BookedMeeting, spots: BookedSpot[] | "all") {
    if (queryClient.isMutating({ mutationKey: cancelReservationsKey })) return;
    setCancelFeedback(null);
    const current = currentSpots(meeting);
    const selected = current.filter((spot) => spot.canCancel && (spots === "all" || spots.some(({ id }) => id === spot.id)));
    const bulk = spots === "all";
    const expired = bulk ? expiredSpotsMessage(current, lang) : undefined;
    setBookingClock(Date.now());
    if (!selected.length) {
      setCancelFeedback({ meetingId: meeting.id, tone: "error", message: expired ?? copy.errorLocked });
      return;
    }
    cancelMutation.reset();
    setPendingCancel({ meeting: { ...meeting, bookedSpots: current }, spots: selected, bulk, expired });
  }

  function dismissCancellation() {
    cancelMutation.reset();
    setPendingCancel(null);
  }

  function confirmCancellation() {
    if (!pendingCancel || queryClient.isMutating({ mutationKey: cancelReservationsKey })) return;
    const updatedSpots = currentSpots(pendingCancel.meeting);
    const current = updatedSpots.filter((spot) => spot.canCancel && pendingCancel.spots.some(({ id }) => id === spot.id));
    if (current.length !== pendingCancel.spots.length) {
      setBookingClock(Date.now());
      const expired = pendingCancel.bulk ? expiredSpotsMessage(updatedSpots, lang) : undefined;
      if (pendingCancel.bulk && current.length) {
        // The selection changed while the dialog was open. Confirm the new selection first.
        setPendingCancel({ ...pendingCancel, spots: current, expired });
      } else {
        dismissCancellation();
        setCancelFeedback({ meetingId: pendingCancel.meeting.id, tone: "error", message: expired ?? copy.errorLocked });
      }
      return;
    }
    if (current.some((spot, index) => spot.withoutCredit !== pendingCancel.spots[index].withoutCredit)) {
      setPendingCancel({ ...pendingCancel, spots: current });
      return;
    }
    cancelMutation.mutate({ ...pendingCancel, meeting: { ...pendingCancel.meeting, bookedSpots: updatedSpots }, spots: current });
  }

  const managedSpots = manageMeeting
    ? (visibleMeetings.find(({ id }) => id === manageMeeting.id)?.bookedSpots ??
        pendingCancel?.meeting.bookedSpots ?? [])
    : [];
  const sheetFeedback = cancelFeedback && managedSpots.length > 0 && cancelFeedback.meetingId === manageMeeting?.id
    ? cancelFeedback
    : undefined;

  useEffect(() => {
    if (manageMeeting && !managedSpots.length && !pendingCancel) setManageMeeting(null);
  }, [manageMeeting, managedSpots.length, pendingCancel]);

  useEffect(() => {
    if (pendingCancel || manageMeeting) return;
    // Successful cancellation can remove the button that opened the overlay.
    if (document.activeElement === document.body && cancelMutation.isSuccess) {
      dateButtonRef.current?.focus({ preventScroll: true });
    }
  }, [pendingCancel, manageMeeting, cancelMutation.isSuccess]);

  // En vista día el cambio es tan seco que en móvil no se siente el swipe:
  // un slide corto en la dirección del gesto (sin seguir el dedo) lo marca
  // sin alargar el gesto. Null en el primer pintado: no animar el mount.
  const [dayEnter, setDayEnter] = useState<"next" | "prev" | null>(null);

  function enterDay(direction: "next" | "prev") {
    if (view === "day") setDayEnter(direction);
  }

  function goPrev() {
    allowAutoSkipRef.current = false;
    didNavigateRef.current = true;
    enterDay("prev");
    setAnchorIso(toIsoDate(shiftAnchor(anchor, view, -1)));
  }

  function goNext() {
    allowAutoSkipRef.current = false;
    didNavigateRef.current = true;
    enterDay("next");
    setAnchorIso(toIsoDate(shiftAnchor(anchor, view, 1)));
  }

  // Swipe horizontal en la vista dia (movil): deslizar cambia de dia, igual
  // que las flechas. Solo se dispara con gestos claramente horizontales para
  // no pelearse con el scroll vertical de la lista.
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  function handleTouchStart(event: React.TouchEvent) {
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(event: React.TouchEvent) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;

    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

    if (dx < 0 && canGoNext) goNext();
    else if (dx > 0 && canGoPrev) goPrev();
  }

  const viewToggle =
    allowViewChange ? (
      <div className="gafa-segmented gafa-segmented--compact" role="group" aria-label={ui.view}>
        <button
          type="button"
          aria-pressed={view === "day"}
          onClick={() => {
            allowAutoSkipRef.current = true;
            setView("day");
          }}
        >
          {ui.day}
        </button>
        <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>
          {ui.week}
        </button>
      </div>
    ) : null;

  const calendarEmpty = (
    // Un solo estado vacio con el mismo alto que el calendario: siete columnas
    // vacias no aportan nada y el brinco de alto se nota feo.
    <div className="gafa-empty-state gafa-empty-state--calendar">
      <strong>{hasActiveFilters ? ui.emptyFiltered : ui.emptyRange}</strong>
      <span>{hasActiveFilters ? ui.emptyFilteredHint : ui.emptyRangeHint}</span>
      {hasActiveFilters ? (
        <button className="gafa-sdk-button gafa-sdk-button--secondary" type="button" onClick={clearFilters}>
          {ui.clearFilters}
        </button>
      ) : null}
    </div>
  );

  const dayBody =
    visibleMeetings.length === 0 ? (
      calendarEmpty
    ) : (
      <DayColumn
        date={anchor}
        loading={isUpdating}
        meetings={meetingsByIsoDay.get(toIsoDate(anchor)) ?? []}
        onSelect={openMeeting}
      />
    );

  return (
    <WidgetShell>
      <ToastHost />
      <CalendarToolbar
        toolbarRef={toolbarRef}
        lang={lang}
        dateButtonRef={dateButtonRef}
        anchor={anchor}
        range={range}
        locale={locale}
        view={view}
        viewToggle={viewToggle}
        bookableDays={bookableDays}
        minIso={todayIso}
        maxIso={horizonIso}
        onPickDate={(iso) => {
          allowAutoSkipRef.current = false;
          didNavigateRef.current = true;
          if (iso !== anchorIso) enterDay(iso > anchorIso ? "next" : "prev");
          setAnchorIso(iso);
        }}
        onPrev={goPrev}
        onNext={goNext}
        onToday={() => {
          allowAutoSkipRef.current = true;
          didNavigateRef.current = false;
          // En semana, "Hoy" tambien re-encuadra el scroll al dia disponible
          // aunque ya estemos en la misma ventana de 7 dias.
          weekScrolledKeyRef.current = undefined;
          setTodayTick((tick) => tick + 1);
          // Día: si hoy ya no tiene cupo, salta al primer día con horarios.
          // Semana: siempre arranca en el día de consulta (7 visibles).
          const targetIso =
            view === "week"
              ? todayIso
              : firstBookableDayIso && firstBookableDayIso !== todayIso
                ? firstBookableDayIso
                : todayIso;
          if (targetIso !== anchorIso) enterDay(targetIso > anchorIso ? "next" : "prev");
          setAnchorIso(targetIso);
        }}
        isRefreshing={isUpdating}
        canGoPrev={canGoPrev}
        canGoNext={canGoNext}
        filterBar={
          <CalendarFilterBar
            lang={lang}
            activeBrandSlug={activeBrand?.slug}
            brands={bookableBrands}
            filters={filters}
            loading={discoveringLocations}
            locations={locations}
            locationSelectValue={locationSelectValue}
            onChange={(updater) => {
              allowAutoSkipRef.current = true;
              setSelectedFilters(updater);
            }}
            selected={{ ...selectedFilters, serviceIds: selectedServiceIds, staffIds: selectedStaffIds }}
            serviceOptions={serviceOptions}
            staffOptions={staffOptions}
            timeOfDay={timeOfDay}
            timeOfDayOptions={timeOfDayOptions}
            onTimeOfDayChange={setTimeOfDay}
          />
        }
      />

      {hasError ? <p className="gafa-sdk-state gafa-sdk-state--error">{ui.loadError}</p> : null}
      <CancellationStatus feedback={sheetFeedback ? undefined : cancelFeedback ?? undefined} />

      <BookedMeetingActions.Provider
        value={{ lang, locale, busy: cancellationBusy, onCancel: startCancellation, onManage: openBookedSpots }}
      >
        {isLoading || (visibleMeetings.length === 0 && isUpdating) ? (
          <CalendarSkeleton view={view} />
        ) : view === "day" ? (
          <div className="gafa-day-swipe" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
            <div key={toIsoDate(anchor)} className="gafa-day-pane" data-enter={dayEnter ?? undefined}>
              {dayBody}
            </div>
          </div>
        ) : visibleMeetings.length === 0 ? (
          calendarEmpty
        ) : (
          <div className="gafa-week-grid" ref={weekGridRef}>
            {days.map((day) => (
              <DayColumn
                key={toIsoDate(day)}
                compact
                date={day}
                loading={isUpdating}
                meetings={meetingsByIsoDay.get(toIsoDate(day)) ?? []}
                onSelect={openMeeting}
                showWeekMeetingNotes={showWeekMeetingNotes}
              />
            ))}
          </div>
        )}
      </BookedMeetingActions.Provider>

      {selectedMeeting ? (
        <ReservationFlow
          client={client}
          captcha={captcha}
          language={language}
          locale={locale}
          meeting={selectedMeeting}
          brandSlug={getMeetingBrandSlug(selectedMeeting, activeBrand)}
          locationSlug={getMeetingLocationSlug(selectedMeeting, activeLocation)}
          locationName={selectedMeeting.location?.name ?? activeLocation?.name}
          crossSell={crossSell}
          onClose={() => setSelectedMeeting(null)}
        />
      ) : null}
      {manageMeeting && managedSpots.length ? (
        <BookedSpotsSheet
          lang={lang}
          title={manageMeeting.service?.name ?? manageMeeting.serviceName ?? manageMeeting.name}
          meta={formatBookedMeetingMeta(manageMeeting, locale)}
          spots={managedSpots}
          busy={cancelMutation.isPending}
          confirming={Boolean(pendingCancel)}
          feedback={sheetFeedback}
          onClose={() => setManageMeeting(null)}
          onCancel={(spot) => startCancellation(manageMeeting, [spot])}
          onCancelAll={() => startCancellation(manageMeeting, "all")}
        />
      ) : null}

      {pendingCancel ? (
        <SdkBodyOverlay className="gafa-booked-confirm-host" lockScroll={!manageMeeting}>
          <ConfirmDialog
            tone="danger"
            title={confirmCancelTitle(pendingCancel.spots, lang)}
            description={
              <>
                <span className="gafa-confirm__subject">{confirmCancelSubject(pendingCancel.spots, lang)}</span>
                {confirmCancelBody(pendingCancel.spots, lang)}
                {pendingCancel.expired && <> {pendingCancel.expired}</>}
              </>
            }
            confirmLabel={copy.confirm}
            cancelLabel={copy.keep}
            busyLabel={copy.busy}
            busy={cancelMutation.isPending}
            onConfirm={confirmCancellation}
            onDismiss={dismissCancellation}
          />
        </SdkBodyOverlay>
      ) : null}
    </WidgetShell>
  );
}

function CalendarToolbar({
  toolbarRef,
  lang,
  dateButtonRef,
  anchor,
  range,
  locale,
  view,
  viewToggle,
  bookableDays,
  minIso,
  maxIso,
  onPickDate,
  onPrev,
  onNext,
  onToday,
  isRefreshing,
  canGoPrev,
  canGoNext,
  filterBar,
}: {
  toolbarRef: Ref<HTMLDivElement>;
  lang: SdkLang;
  dateButtonRef: Ref<HTMLButtonElement>;
  anchor: Date;
  range: DateRange;
  locale: string;
  view: CalendarView;
  viewToggle: React.ReactNode;
  bookableDays: Set<string>;
  minIso: string;
  maxIso: string;
  onPickDate(iso: string): void;
  onPrev(): void;
  onNext(): void;
  onToday(): void;
  isRefreshing: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  filterBar: React.ReactNode;
}) {
  const ui = calendarUiCopy[lang];
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [pickerOpen]);

  // Corto a proposito: en movil "Martes, 11 de agosto" se comia toda una fila.
  const label =
    view === "day"
      ? formatCalendarDay(anchor, locale)
      : formatRangeLabel(range, locale);

  // El estado "seleccionado" de Hoy solo aplica en vista dia: en semana el
  // boton es solo un atajo para volver, no un estado.
  const todayIso = toIsoDate(new Date());
  const viewingToday = view === "day" && toIsoDate(anchor) === todayIso;

  return (
    // Movil: dos filas (vista+filtros / navegacion). Desktop: una sola fila con
    // la navegacion y la fecha AL CENTRO. Mismo DOM, lo acomoda el CSS.
    <div className="gafa-calendar-toolbar-container">
      <div className="gafa-calendar-toolbar" ref={toolbarRef}>
        <div className="gafa-calendar-toolbar__view">{viewToggle}</div>

        <div className="gafa-calendar-toolbar__nav-group">
          <div className="gafa-calendar-toolbar__nav">
            <button
              className="gafa-icon-button"
              type="button"
              disabled={!canGoPrev}
              onClick={onPrev}
              aria-label={view === "day" ? ui.prevDay : ui.prevWeek}
            >
              <ChevronIcon direction="left" />
            </button>
            <button
              className="gafa-icon-button"
              type="button"
              disabled={!canGoNext}
              onClick={onNext}
              aria-label={view === "day" ? ui.nextDay : ui.nextWeek}
              title={canGoNext ? undefined : ui.noLater}
            >
              <ChevronIcon direction="right" />
            </button>
            <button
              className="gafa-calendar-today"
              type="button"
              aria-pressed={viewingToday}
              onClick={onToday}
              title={viewingToday ? ui.viewingToday : ui.backToday}
            >
              {ui.today}
            </button>
          </div>

          <div className="gafa-calendar-toolbar__label" ref={pickerRef}>
            <button
              className="gafa-calendar-date-button"
              ref={dateButtonRef}
              type="button"
              aria-expanded={pickerOpen}
              aria-haspopup="dialog"
              title={ui.pickDate}
              onClick={() => setPickerOpen((open) => !open)}
            >
              <CalendarIcon />
              <strong aria-live="polite">{label}</strong>
            </button>
            {/* Spinner de ancho fijo: el texto "actualizando..." hacia brincar
                la fila a tres lineas mientras cargaba. */}
            {isRefreshing ? (
              <span className="gafa-toolbar-spinner" role="status" aria-label={ui.refreshing} />
            ) : null}

            {pickerOpen ? (
              <DatePickerPopover
                lang={lang}
                anchor={anchor}
                locale={locale}
                bookableDays={bookableDays}
                minIso={minIso}
                maxIso={maxIso}
                onPick={(iso) => {
                  setPickerOpen(false);
                  onPickDate(iso);
                }}
              />
            ) : null}
          </div>
        </div>

        <div className="gafa-calendar-toolbar__filters">{filterBar}</div>
      </div>
    </div>
  );
}

/**
 * Mini calendario para saltar a una fecha: dias con clases activos, el resto
 * deshabilitado. Acotado a hoy → horizonte publicado (calendar_days).
 */
function DatePickerPopover({
  lang,
  anchor,
  locale,
  bookableDays,
  minIso,
  maxIso,
  onPick,
}: {
  lang: SdkLang;
  anchor: Date;
  locale: string;
  bookableDays: Set<string>;
  minIso: string;
  maxIso: string;
  onPick(iso: string): void;
}) {
  const ui = calendarUiCopy[lang];
  return (
    <div className="gafa-datepicker" role="dialog" aria-label={ui.pickDate}>
      <MonthCalendar
        labels={ui}
        locale={locale}
        selectedIso={toIsoDate(anchor)}
        minIso={minIso}
        maxIso={maxIso}
        isDayEnabled={(iso) => bookableDays.has(iso)}
        isDayMarked={(iso) => bookableDays.has(iso)}
        onPick={onPick}
      />
      <p className="gafa-datepicker__hint">{ui.bookableDays}</p>
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3.5 9.5h17" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={direction === "left" ? "M14.5 5.5 8 12l6.5 6.5" : "M9.5 5.5 16 12l-6.5 6.5"}
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DayColumn({
  date,
  meetings,
  onSelect,
  compact = false,
  loading = false,
  showWeekMeetingNotes = false,
}: {
  date: Date;
  meetings: Meeting[];
  onSelect(meeting: Meeting): void;
  compact?: boolean;
  loading?: boolean;
  showWeekMeetingNotes?: boolean;
}) {
  const calendar = useContext(BookedMeetingActions);
  const locale = calendar?.locale ?? resolveSdkLocale();
  const ui = calendarUiCopy[calendar?.lang ?? "es"];

  // Igual que en la vista de dia: lo reservable ARRIBA y lo finalizado al
  // fondo, para ver la primera clase disponible sin scrollear entre lo que
  // ya paso (solo afecta al dia de hoy; los demas dias no mezclan estados).
  const orderedMeetings = compact
    ? [...meetings.filter((meeting) => !meeting.passed), ...meetings.filter((meeting) => meeting.passed)]
    : meetings;

  return (
    <section
      className="gafa-day-column"
      data-iso={toIsoDate(date)}
      data-today={isToday(date) ? "true" : undefined}
      data-standalone={compact ? undefined : "true"}
    >
      {compact ? (
        <header className="gafa-day-column__header">
          <span className="gafa-day-column__weekday">{new Intl.DateTimeFormat(locale, { weekday: "short" }).format(date)}</span>
          <span className="gafa-day-column__number">{date.getDate()}</span>
        </header>
      ) : null}

      {meetings.length === 0 ? (
        loading ? (
          <div className="gafa-day-column__list" aria-busy="true" aria-live="polite">
            <span className="gafa-sr-only">{ui.loading}</span>
            <span className="gafa-skeleton gafa-skeleton--card" aria-hidden="true" />
            <span className="gafa-skeleton gafa-skeleton--card" aria-hidden="true" />
            <span className="gafa-skeleton gafa-skeleton--card" aria-hidden="true" />
          </div>
        ) : (
          <p className="gafa-day-column__empty">{ui.emptyDay}</p>
        )
      ) : compact ? (
        <div className="gafa-day-column__list">
          {orderedMeetings.map((meeting) => (
            <MeetingCard
              key={meeting.id}
              compact={compact}
              meeting={meeting}
              onSelect={onSelect}
              showWeekMeetingNotes={showWeekMeetingNotes}
            />
          ))}
        </div>
      ) : (
        <StandaloneDaySections meetings={meetings} onSelect={onSelect} />
      )}
    </section>
  );
}

/**
 * Vista de un solo dia, agrupada por franja como subtitulos.
 *
 * Cuando el dia es HOY y ya pasaron clases, lo reservable va ARRIBA (empezando
 * por la franja en la que estas) y lo finalizado se manda al fondo bajo su
 * propio subtitulo: abrir el calendario a las 7pm y tener que scrollear entre
 * todo lo que ya paso para encontrar que puedes reservar era lo primero que se
 * sentia mal.
 */
function StandaloneDaySections({
  meetings,
  onSelect,
}: {
  meetings: Meeting[];
  onSelect(meeting: Meeting): void;
}) {
  const ui = calendarUiCopy[useContext(BookedMeetingActions)?.lang ?? "es"];
  const upcoming = meetings.filter((meeting) => !meeting.passed);
  const finished = meetings.filter((meeting) => meeting.passed);
  const splitDay = upcoming.length > 0 && finished.length > 0;

  const sections = groupByTimeOfDay(splitDay ? upcoming : meetings).map(([slot, slotMeetings]) => ({
    key: slot as string,
    title: ui.timeOfDay[slot],
    meetings: slotMeetings,
  }));

  if (splitDay) {
    sections.push({ key: "finished", title: ui.ended, meetings: finished });
  }

  return (
    <>
      {sections.map((section) => (
        <section className="gafa-day-slot" key={section.key}>
          <h3 className="gafa-day-slot__title">{section.title}</h3>
          <div className="gafa-day-column__list">
            {section.meetings.map((meeting) => (
              <MeetingCard
                key={meeting.id}
                compact={false}
                meeting={meeting}
                onSelect={onSelect}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function groupByTimeOfDay(meetings: Meeting[]): Array<[Exclude<TimeOfDay, "all">, Meeting[]]> {
  const slots: Array<Exclude<TimeOfDay, "all">> = ["am", "tarde", "pm"];

  return slots
    .map((slot): [Exclude<TimeOfDay, "all">, Meeting[]] => [
      slot,
      meetings.filter((meeting) => matchesTimeOfDay(getMeetingStart(meeting), slot, meeting.timezone)),
    ])
    .filter(([, slotMeetings]) => slotMeetings.length > 0);
}

function meetingClassNotes(meeting: Meeting): string | undefined {
  const text = meeting.description?.replace(/\s+/g, " ").trim();
  return text || undefined;
}

function MeetingCard({
  meeting,
  onSelect,
  compact,
  showWeekMeetingNotes = false,
}: {
  meeting: BookedMeeting;
  onSelect(meeting: Meeting): void;
  compact: boolean;
  showWeekMeetingNotes?: boolean;
}) {
  const booked = useContext(BookedMeetingActions);
  const lang = booked?.lang ?? "es";
  const locale = booked?.locale ?? resolveSdkLocale(lang);
  const ui = calendarUiCopy[lang];
  const soldOut = isSoldOut(meeting);
  const waitlist = showsWaitlistPill(meeting);
  const duration = getDurationMinutes(meeting);
  // El legacy directamente oculta las clases que ya pasaron; aqui se dejan
  // visibles pero apagadas, para que el dia se entienda completo.
  const passed = Boolean(meeting.passed);
  // Foto del coach SOLO si la marca la tiene cargada (Fitspin sí, Bunker no):
  // sin foto la tarjeta se queda exactamente igual que antes. Y solo si hay
  // miniatura: el original que devuelve la API llega a pesar 15 MB para un
  // circulo de 36 px, asi que sin transformaciones no se pinta.
  const staffPhoto = meeting.staff?.photoUrl;
  const showsPhoto = useRemoteImageEnabled(staffPhoto);
  const notes = meetingClassNotes(meeting);
  const hooks = meetingCardHooks(meeting);
  const inlineWeekNotes = compact && showWeekMeetingNotes;
  const showInlineNotes = Boolean(notes) && (!compact || inlineWeekNotes);
  const showInfoTip = Boolean(notes) && compact && !inlineWeekNotes;

  const spots = meeting.bookedSpots ?? [];
  const showBookedFooter = Boolean(booked && !passed && spots.length);
  const body = (
    <>
        <RemoteImage
          className="gafa-meeting-staff-photo"
          src={staffPhoto}
          size={36}
          gravity="face"
          alt=""
          aria-hidden="true"
        />
        <span className="gafa-meeting-card__top">
          <span className="gafa-meeting-time">{formatTime(getMeetingStart(meeting), locale, meeting.timezone)}</span>
          {duration && !compact ? <span className="gafa-meeting-duration">{duration} min</span> : null}
        </span>

        <span className="gafa-meeting-name">{meeting.service?.name ?? meeting.serviceName ?? meeting.name}</span>
        {showInlineNotes ? <span className="gafa-meeting-desc">{notes}</span> : null}

        <span className="gafa-meeting-detail gafa-meeting-staff">
          <PersonIcon />
          {getStaffName(meeting, lang)}
        </span>
        {meeting.location?.name ? (
          <span className="gafa-meeting-detail gafa-meeting-location">
            <LocationIcon />
            {meeting.location.name}
          </span>
        ) : null}

        {passed ? (
          <span className="gafa-availability-pill gafa-availability-pill--passed">{ui.finished}</span>
        ) : showBookedFooter ? null : (
          <AvailabilityPill meeting={meeting} lang={lang} locale={locale} />
        )}
    </>
  );

  const attrs = {
    className: hooks.className,
    "data-service": hooks.service || undefined,
    "data-service-id": hooks.serviceId || undefined,
    "data-daypart": hooks.daypart || undefined,
    "data-sold-out": soldOut && !waitlist ? "true" : undefined,
    "data-waitlist": waitlist ? "true" : undefined,
    "data-passed": passed ? "true" : undefined,
    "data-compact": compact ? "true" : undefined,
    "data-has-photo": showsPhoto ? "true" : undefined,
    "data-week-notes": inlineWeekNotes && notes ? "inline" : undefined,
    "data-has-info": showInfoTip ? "true" : undefined,
  };

  if (showBookedFooter || showInfoTip) {
    return (
      <article {...attrs} data-booked={showBookedFooter ? "true" : undefined}>
        <button className="gafa-meeting-card__open" type="button" disabled={passed} onClick={() => onSelect(meeting)}>
          {body}
        </button>
        {showInfoTip ? (
          <button
            className="gafa-meeting-extra"
            type="button"
            aria-label={calendarCopy[lang].info}
            onClick={() => onSelect(meeting)}
          >
            <span className="gafa-meeting-extra__mark" aria-hidden="true">i</span>
            <span className="gafa-meeting-extra__tip" aria-hidden="true">{notes}</span>
          </button>
        ) : null}
        {showBookedFooter && booked ? (
          <BookedMeetingFooter
            spots={spots}
            lang={booked.lang}
            compact={compact}
            busy={booked.busy}
            onCancel={(next) => booked.onCancel(meeting, next)}
            onManage={() => booked.onManage(meeting)}
          />
        ) : null}
      </article>
    );
  }

  return (
    <button {...attrs} type="button" disabled={passed} onClick={() => onSelect(meeting)}>
      {body}
    </button>
  );
}

function PersonIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8" r="3.4" stroke="currentColor" strokeWidth="2" />
      <path d="M5 20a7 7 0 0 1 14 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * La duracion no viene como campo propio: se calcula del inicio y el fin,
 * que es lo mismo que muestra el theme legacy.
 */
function getDurationMinutes(meeting: Meeting): number | null {
  if (meeting.durationMinutes) return meeting.durationMinutes;
  if (!meeting.endsAt) return null;

  const start = new Date(getMeetingStart(meeting)).getTime();
  const end = new Date(meeting.endsAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;

  return Math.round((end - start) / 60000);
}

function CalendarSkeleton({ view }: { view: CalendarView }) {
  const columns = view === "week" ? 7 : 1;

  return (
    <div className={view === "week" ? "gafa-week-grid" : ""} aria-hidden="true">
      {Array.from({ length: columns }).map((_, columnIndex) => (
        <section className="gafa-day-column" key={columnIndex}>
          <header className="gafa-day-column__header">
            <span className="gafa-skeleton gafa-skeleton--line" style={{ width: "60%" }} />
          </header>
          <div className="gafa-day-column__list">
            {Array.from({ length: view === "week" ? 3 : 6 }).map((__, cardIndex) => (
              <span className="gafa-skeleton gafa-skeleton--card" key={cardIndex} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CalendarFilterBar({
  lang = "es",
  activeBrandSlug,
  brands,
  filters,
  loading = false,
  locations,
  locationSelectValue,
  onChange,
  selected,
  serviceOptions,
  staffOptions,
  timeOfDay,
  timeOfDayOptions,
  onTimeOfDayChange,
}: {
  lang?: SdkLang;
  activeBrandSlug?: string;
  brands: Brand[];
  filters: NonNullable<CalendarWidgetProps["filters"]>;
  loading?: boolean;
  locations: Location[];
  locationSelectValue: string;
  onChange: React.Dispatch<React.SetStateAction<CalendarFiltersState>>;
  selected: CalendarFiltersState;
  serviceOptions: Array<{ id: number; name: string }>;
  staffOptions: Array<{ id: number; name: string; photoUrl?: string }>;
  timeOfDay: TimeOfDay;
  timeOfDayOptions: Set<Exclude<TimeOfDay, "all">>;
  onTimeOfDayChange(value: TimeOfDay): void;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const selectedServiceIds = selected.serviceIds ?? [];
  const selectedStaffIds = selected.staffIds ?? [];
  const ui = calendarUiCopy[lang];
  const activeCount =
    Number(selectedServiceIds.length > 0) + Number(selectedStaffIds.length > 0) + Number(timeOfDay !== "all");

  // Cerrar al hacer click fuera: el panel flota encima del calendario.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Con una sola sede el select no aporta; con varias, "Todos" es el default.
  const showLocation = Boolean(filters.location) && locations.length > 1;
  const locationSelectLabel =
    locationSelectValue === ""
      ? ui.all
      : (locations.find((location) => String(location.id) === locationSelectValue)?.name ?? ui.all);
  const showBrand = Boolean(filters.brand) && brands.length > 1;
  // El boton solo aparece cuando hay algo real que filtrar: con un unico
  // servicio y sin coaches distintos no aporta nada. Si hay filtros activos se
  // muestra siempre, para poder limpiarlos.
  const showService = Boolean(filters.service) && serviceOptions.length > 1;
  const showStaff = Boolean(filters.staff) && staffOptions.length > 1;
  const showTimeOfDay = timeOfDayOptions.size > 1 || timeOfDay !== "all";
  const hasPanelFilters = showService || showStaff || showBrand || showTimeOfDay || activeCount > 0;

  const timeChips: TimeOfDay[] = [
    "all",
    ...(["am", "tarde", "pm"] as const).filter((slot) => timeOfDayOptions.has(slot)),
  ];

  // Mientras cargan las sedes se reserva el MISMO espacio con placeholders:
  // sin esto los filtros aparecian tarde y empujaban todo el header.
  if (loading) {
    return (
      <div className="gafa-filterbar" aria-hidden="true">
        <span className="gafa-skeleton gafa-filterbar-skeleton gafa-filterbar-skeleton--location" />
        <span className="gafa-skeleton gafa-filterbar-skeleton gafa-filterbar-skeleton--toggle" />
      </div>
    );
  }

  return (
    <div className="gafa-filterbar" ref={panelRef}>
      {/* La sede es EL filtro que todo el mundo usa: se queda a la vista. */}
      {showLocation ? (
        <label className="gafa-filterbar-location">
          <LocationIcon />
          <span className="gafa-filterbar-location__value" title={locationSelectLabel}>
            {compactLocationLabel(locationSelectLabel)}
          </span>
          <select
            aria-label={bookedCopy[lang].location}
            value={locationSelectValue}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                locationId: event.target.value === "" ? null : toOptionalNumber(event.target.value),
              }))
            }
          >
            <option value="">{ui.all}</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {hasPanelFilters ? (
        <button
          className="gafa-filterbar-toggle"
          type="button"
          aria-expanded={open}
          aria-label={ui.filters}
          onClick={() => setOpen(!open)}
        >
          <FilterIcon />
          <span className="gafa-filterbar-toggle__label">{ui.filters}</span>
          {activeCount > 0 ? <span className="gafa-filterbar-count">{activeCount}</span> : null}
        </button>
      ) : null}

      {open ? (
        <div className="gafa-filterbar-panel" role="group" aria-label={ui.calendarFilters}>
          {showBrand ? (
            <label className="gafa-calendar-filter">
              <span>{ui.brand}</span>
              <select
                value={selected.brandSlug ?? activeBrandSlug ?? ""}
                onChange={(event) =>
                  onChange((current) => ({ ...current, brandSlug: event.target.value, locationId: undefined }))
                }
              >
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.slug}>
                    {brand.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {showService || selectedServiceIds.length > 0 ? (
            <FilterMultiSelect
              name="service"
              label={ui.service}
              options={mergeMissingFilterOptions(serviceOptions, selectedServiceIds, ui.emptyRange)}
              selectedIds={selectedServiceIds}
              countLabel={ui.serviceCount}
              allLabel={ui.all}
              noMatchesLabel={ui.noMatches}
              onChange={(ids) =>
                onChange((current) => ({
                  ...current,
                  serviceIds: ids.length ? ids : null,
                }))
              }
            />
          ) : null}

          {showStaff || selectedStaffIds.length > 0 ? (
            <FilterMultiSelect
              name="staff"
              label={ui.staff}
              showAvatars
              searchable
              searchPlaceholder={ui.searchCoach}
              options={mergeMissingFilterOptions(staffOptions, selectedStaffIds, ui.emptyRange)}
              selectedIds={selectedStaffIds}
              countLabel={ui.coachCount}
              allLabel={ui.all}
              noMatchesLabel={ui.noMatches}
              onChange={(ids) =>
                onChange((current) => ({
                  ...current,
                  staffIds: ids.length ? ids : null,
                }))
              }
            />
          ) : null}

          {showTimeOfDay ? (
            <div className="gafa-calendar-filter">
              <span>{ui.time}</span>
              <div className="gafa-chip-row" role="group" aria-label={ui.timeSlot}>
                {timeChips.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="gafa-chip"
                    aria-pressed={timeOfDay === value}
                    onClick={() => onTimeOfDayChange(value)}
                  >
                    {ui.timeOfDay[value]}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {activeCount > 0 ? (
            <button
              className="gafa-sdk-button gafa-sdk-button--secondary"
              type="button"
              onClick={() => {
                onChange((current) => ({ ...current, serviceIds: null, staffIds: null }));
                onTimeOfDayChange("all");
              }}
            >
              {ui.clearFilters}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function FilterIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 6h16M7 12h10m-7 6h4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function LocationIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21s-6.5-5.3-6.5-10.2a6.5 6.5 0 1 1 13 0C18.5 15.7 12 21 12 21Z"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <circle cx="12" cy="10.5" r="2.3" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function formatRangeLabel(range: DateRange, locale: string): string {
  const from = parseIsoDate(range.from);
  const to = parseIsoDate(range.to);
  const sameMonth = from.getMonth() === to.getMonth();
  const monthShort = new Intl.DateTimeFormat(locale, { month: "short" });

  if (sameMonth) {
    return `${from.getDate()}–${to.getDate()} ${monthShort.format(from)}`;
  }

  return `${from.getDate()} ${monthShort.format(from)} – ${to.getDate()} ${monthShort.format(to)}`;
}

type ReservationStep = "detail" | "processing" | "done";

/**
 * Flujo de reserva NATIVO en UN SOLO PASO: el detalle y el mapa de salon (si la
 * clase lo usa) viven en el mismo modal; eliges lugar y confirmas ahi mismo.
 * Solo cae al fancy legacy cuando hay que comprar (sin creditos).
 */
export type ReservationFlowProps = {
  client?: GafaClient;
  captcha?: CaptchaProvider;
  language?: string;
  locale?: string;
  meeting: Meeting;
  brandSlug?: string;
  locationSlug?: string;
  locationName?: string;
  onClose: () => void;
  /** Reserva creada con credito/membresia (sin pasar por el pago). */
  onReserved?: () => void;
  /** Compra terminada dentro del checkout de la clase. */
  onPurchased?: () => void;
  crossSell?: unknown;
};

/**
 * Reserva de UNA clase: detalle público, login al continuar, mapa y créditos,
 * y checkout cuando no hay con qué pagarla. Lo usan tanto el
 * calendario (clic en una clase) como `GafaThemeSDK.openReservation()` desde
 * el JS del sitio, para que las dos entradas se comporten igual.
 */
export function ReservationFlow({
  client,
  captcha,
  language,
  locale: localeProp,
  meeting,
  brandSlug,
  locationSlug,
  locationName,
  onClose,
  onReserved,
  onPurchased,
  crossSell,
}: ReservationFlowProps) {
  const lang = parseSdkLang(language);
  const locale = resolveSdkLocale(localeProp ?? language, lang);
  const queryClient = useQueryClient();

  // El token se lee DIRECTO de localStorage (sincrono): justo despues de
  // loguearse desde "Mi cuenta" (otro arbol de React) el estado tarda un
  // render en llegar, y ahi el flujo volvia a pedir login estando dentro.
  const [hasToken, setHasToken] = useState(() => Boolean(readStoredToken()));

  useEffect(() => {
    return subscribeToAuthChanges(() => {
      setHasToken(Boolean(readStoredToken()));
      queryClient.removeQueries({ queryKey: ["calendar", "session"] });
    });
  }, [queryClient]);

  const sessionQuery = useQuery({
    queryKey: ["calendar", "session"],
    queryFn: () => client!.getProfile(),
    enabled: Boolean(client) && hasToken,
    staleTime: 60_000,
    retry: 2,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
  });

  const isSignedIn =
    hasToken && (Boolean(sessionQuery.data) || sessionQuery.isLoading || sessionQuery.isFetching);

  // Sin cliente (demo) no hay login ni checkout: solo el detalle.
  const [step, setStep] = useState<"auth" | "detail" | "checkout">("detail");
  // El preview se desmonta al pasar a pagar: si no levantamos los lugares acá,
  // `/reservate` nace sin `map_objectsSelected` y la reserva sale en la lista
  // sin posición (el mapa no la ve → se sobrevende el mismo lugar).
  const [pendingSeats, setPendingSeats] = useState<SeatMapObject[]>([]);
  const [pendingInvited, setPendingInvited] = useState<Record<number, InvitedGuest>>({});

  // Login desde cualquier otra parte de la pagina mientras el gate esta
  // abierto: seguir al detalle en vez de dejarlo pidiendo sesion.
  useEffect(() => {
    if (step === "auth" && isSignedIn) setStep("detail");
  }, [isSignedIn, step]);

  if (step === "auth" && client) {
    return (
      <ReservationAuthGate
        lang={lang}
        client={client}
        captcha={captcha}
        meeting={meeting}
        locale={locale}
        brandSlug={meeting.location?.brand?.slug ?? meeting.brandSlug ?? brandSlug ?? ""}
        onClose={onClose}
        onAuthenticated={() => {
          queryClient.invalidateQueries({ queryKey: ["calendar", "session"] });
          setStep("detail");
        }}
      />
    );
  }

  if (step === "checkout" && client) {
    return (
      <CheckoutModal
        key={meeting.id}
        client={client}
        captcha={captcha}
        language={language}
        locale={locale}
        brandSlug={brandSlug}
        locationSlug={locationSlug}
        locationName={locationName ?? meeting.location?.name}
        meeting={meeting}
        seatObjectId={pendingSeats[0]?.id}
        seatObjectIds={pendingSeats.map((seat) => seat.id)}
        seatLabel={formatSeatLabels(pendingSeats.map((seat) => seat.label))}
        invitedData={buildInvitedData(pendingInvited)}
        crossSell={crossSell}
        onClose={onClose}
        onCompleted={() => {
          queryClient.invalidateQueries({ queryKey: calendarMeetingsKey });
          queryClient.invalidateQueries({ queryKey: calendarReservationsKey });
          queryClient.invalidateQueries({ queryKey: ["profile"] });
          queryClient.invalidateQueries({ queryKey: ["calendar", "user-credits"] });
          onPurchased?.();
        }}
      />
    );
  }

  return (
    <ReservationPreviewModal
      client={client}
      meeting={meeting}
      lang={lang}
      locale={locale}
      isSignedIn={isSignedIn}
      brandSlug={brandSlug}
      locationSlug={locationSlug}
      onClose={onClose}
      onContinue={(seats, invited) => {
        // Sin cliente no hay a donde ir; con sesion, el unico camino que queda
        // es comprar (el detalle ya descarto creditos aplicables).
        if (!client) return;
        setPendingSeats(seats);
        setPendingInvited(invited);
        setStep(isSignedIn ? "checkout" : "auth");
      }}
      onReserved={() => {
        // La clase reservada cambia la disponibilidad visible y el perfil.
        queryClient.invalidateQueries({ queryKey: calendarMeetingsKey });
        queryClient.invalidateQueries({ queryKey: calendarReservationsKey });
        queryClient.invalidateQueries({ queryKey: ["profile"] });
        onReserved?.();
      }}
    />
  );
}

function ReservationPreviewModal({
  client,
  meeting,
  lang,
  locale,
  isSignedIn,
  brandSlug: brandSlugProp,
  locationSlug: locationSlugProp,
  onClose,
  onContinue,
  onReserved,
}: {
  client?: GafaClient;
  meeting: Meeting;
  lang: SdkLang;
  locale: string;
  isSignedIn: boolean;
  /** Se pasan cuando el meeting no los trae (reserva abierta por id). */
  brandSlug?: string;
  locationSlug?: string;
  onClose: () => void;
  /** Camino de compra / login: lo maneja el padre (gate o fancy). */
  onContinue: (seats: SeatMapObject[], invited: Record<number, InvitedGuest>) => void;
  onReserved?: () => void;
}) {
  const ui = calendarUiCopy[lang];
  const brandSlug = meeting.location?.brand?.slug ?? meeting.brandSlug ?? brandSlugProp;
  const locationSlug = meeting.location?.slug ?? meeting.locationSlug ?? locationSlugProp;

  const [step, setStep] = useState<ReservationStep>("detail");
  const [selectedSeats, setSelectedSeats] = useState<SeatMapObject[]>([]);
  const [invitedByIndex, setInvitedByIndex] = useState<Record<number, InvitedGuest>>({});
  const [result, setResult] = useState<CreateReservationResult | null>(null);
  const [flowError, setFlowError] = useState<string>();

  // El contexto trae LO REAL del servidor para este meeting: creditos que
  // aplican, mapa con lugares ocupados y si hay lista de espera.
  const contextQuery = useQuery({
    queryKey: ["calendar", "reservation-context", brandSlug, locationSlug, meeting.id],
    queryFn: () =>
      client!.getReservationContext!({
        meetingId: meeting.id,
        brandSlug: brandSlug!,
        locationSlug: locationSlug!,
      }),
    enabled: Boolean(client?.getReservationContext && brandSlug && locationSlug && isSignedIn && !meeting.passed),
    staleTime: 30_000,
    retry: (count, error) => {
      if (error instanceof Error && error.name === "ReservationFormUnavailableError") return false;
      if (isSoldOut(meeting)) return false;
      return count < 1;
    },
    retryDelay: (attempt) => Math.min(800 * 2 ** attempt, 2500),
  });

  const context = isSignedIn && !meeting.passed ? contextQuery.data : undefined;
  const seatMap = context?.seatMap ?? null;
  const seatLimit = context?.simultaneousReservations ?? 1;
  const allowGuests = Boolean(seatMap) && seatLimit > 1;
  const allPaymentOptions = context?.paymentOptions ?? [];
  const seatCount = Math.max(selectedSeats.length, 1);
  const paymentOptions = paymentOptionsForSeats(allPaymentOptions, allowGuests ? selectedSeats.length : 1);
  // Con UNA sola opcion no se pregunta nada; con varias el usuario decide.
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const needsPaymentChoice = paymentOptions.length > 1;
  const activeOption = needsPaymentChoice
    ? (paymentOptions.find((option) => option.id === selectedOptionId) ?? null)
    : (paymentOptions[0] ?? null);
  // Si al cambiar lugares la opción elegida ya no alcanza, se suelta: el
  // usuario vuelve a elegir en vez de quedarse con un radio fantasma.
  const paymentOptionIdsKey = paymentOptions.map((option) => option.id).join("|");
  useEffect(() => {
    if (selectedOptionId && !paymentOptions.some((option) => option.id === selectedOptionId)) {
      setSelectedOptionId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentOptionIdsKey, selectedOptionId]);

  function handleSeatsChange(next: SeatMapObject[]) {
    setInvitedByIndex((guests) => remapGuestsForSeats(selectedSeats, next, guests));
    setSelectedSeats(next);
  }
  const canReserveNative = Boolean(client?.createReservation && context && paymentOptions.length > 0);
  const soldOut = isSoldOut(meeting);
  const waitlistCard = showsWaitlistPill(meeting);
  const notes = meetingClassNotes(meeting);
  const contextFailed = contextQuery.isError;
  // Fuente de verdad: `is_valid_for_waitlist` del create-form-template (v1).
  // Si falla el template, no se ofrece comprar ni unirse a la lista.
  const classAction = fullClassAction({
    soldOut,
    waitlistEnabled: context?.waitlistAvailable === true,
    hasPaymentOption: paymentOptions.length > 0,
    contextReady: Boolean(context) || contextFailed,
  });
  const joinWaitlistNow = classAction === "join-waitlist";
  const buyToWaitlist = classAction === "buy-to-waitlist";
  const classFullNoWaitlist = classAction === "full" || (!isSignedIn && soldOut && !waitlistCard);
  // El mapa se muestra SIEMPRE que exista, tengas o no creditos aplicables:
  // antes, sin creditos, ni siquiera se pintaba y se saltaba directo a "debes
  // comprar" sin dejar ver el salon ni elegir lugar. En clase llena / waitlist
  // no hay lugar que elegir: el modal nace compacto, aunque el salón tenga mapa.
  const needsSeat = Boolean(context && seatMap && !soldOut && !waitlistCard);
  const contextLoading = isSignedIn && !meeting.passed && (contextQuery.isPending || contextQuery.isFetching) && !context;
  const wideLayout = reservationShowsSeatMapLayout({
    hasSeatMap: meeting.hasSeatMap,
    hasLoadedSeatMap: needsSeat,
    contextLoading,
    soldOut,
    waitlist: waitlistCard || joinWaitlistNow || buyToWaitlist || classFullNoWaitlist,
  });

  async function confirmReservation(seats: SeatMapObject[]) {
    if (!client?.createReservation || !context) return;
    setStep("processing");
    setFlowError(undefined);
    try {
      const ids = seats.map((seat) => seat.id);
      const created = await client.createReservation({
        brandSlug: context.brandSlug,
        locationSlug: context.locationSlug,
        meetingId: context.meetingId,
        userProfileId: context.userProfileId,
        seatObjectId: ids[0],
        seatObjectIds: ids.length ? ids : undefined,
        invitedData: buildInvitedData(invitedByIndex),
        // Siempre la opción que el usuario ve (aunque sea la única). Sin esto
        // gafa.fit elige solo: membresía primero y luego el primer crédito
        // válido, que en varios lugares puede no ser el paquete mostrado.
        selectedCredit: selectedCreditForReservation(activeOption, paymentOptions),
      });
      setResult(created);
      setStep("done");
      onReserved?.();
    } catch (err) {
      setFlowError(err instanceof Error ? err.message : ui.bookingError);
      setStep("detail");
    }
  }

  function handlePrimary() {
    if (!isSignedIn) {
      onContinue(selectedSeats, invitedByIndex);
      return;
    }
    if (joinWaitlistNow) {
      void confirmReservation([]);
      return;
    }
    if (buyToWaitlist || !canReserveNative) {
      // Compra: el padre abre el checkout con la clase anclada y los lugares
      // elegidos. Tras pagar, `/reservate` manda `map_objectsSelected`.
      onContinue(selectedSeats, invitedByIndex);
      return;
    }
    void confirmReservation(needsSeat ? selectedSeats : []);
  }

  // Con mapa vivo (clase no llena / no waitlist) el lugar es obligatorio
  // también al comprar: si no, Buq crea la reserva sin posición.
  const seatRequired = needsSeat && !joinWaitlistNow && !buyToWaitlist;

  const selectedLabels = formatSeatLabels(selectedSeats.map((seat) => seat.label));
  const invalidGuestEmail = guestsHaveInvalidEmail(invitedByIndex);

  const primaryDisabled =
    step === "processing" ||
    (isSignedIn && contextQuery.isLoading) ||
    classFullNoWaitlist ||
    (seatRequired && selectedSeats.length === 0) ||
    invalidGuestEmail ||
    (canReserveNative && needsPaymentChoice && !activeOption);

  let primaryLabel: string;
  if (classFullNoWaitlist) {
    primaryLabel = ui.classFull;
  } else if (!isSignedIn) {
    primaryLabel = waitlistCard ? ui.joinWaitlist : ui.continueBooking;
  } else if (contextQuery.isLoading) {
    primaryLabel = ui.book;
  } else if (joinWaitlistNow) {
    primaryLabel = ui.joinWaitlist;
  } else if (buyToWaitlist) {
    primaryLabel = ui.buyWaitlist;
  } else if (canReserveNative && needsPaymentChoice && !activeOption) {
    primaryLabel = ui.choosePayment;
  } else if (needsSeat) {
    const action = canReserveNative ? ui.book : ui.buy;
    primaryLabel = selectedSeats.length > 1
      ? `${action} ${ui.spotCount(selectedSeats.length)}`
      : selectedSeats.length === 1
        ? `${action} ${ui.spotForAction(selectedLabels)}`
        : ui.chooseSpot;
  } else if (canReserveNative) {
    primaryLabel = activeOption?.kind === "membership" ? ui.useMembership : ui.usePackage;
  } else {
    primaryLabel = ui.buyAndBook;
  }

  return (
    <SdkBodyOverlay
      className="gafa-reservation-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reservation-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="gafa-reservation-sheet"
        data-step={step}
        data-has-map={wideLayout && step !== "done" ? "true" : undefined}
      >
        <button className="gafa-reservation-close" type="button" aria-label={ui.closeReservation} onClick={onClose}>
          <CloseIcon />
        </button>

        {step !== "done" ? (
          <>
            <div className="gafa-reservation-hero">
              <span className="gafa-eyebrow">{ui.details}</span>
              <h3 id="reservation-title">{meeting.service?.name ?? meeting.serviceName ?? meeting.name}</h3>
              {notes ? <p className="gafa-reservation-notes">{notes}</p> : null}
            </div>

            <div className="gafa-reservation-body">
              <div className="gafa-reservation-info">
                {/* TODA la info en una sola lista ordenada, nada suelto. */}
                <div className="gafa-reservation-summary">
                  <div>
                    <span>{ui.date}</span>
                    <strong>{formatMeetingDay(meeting, locale)}</strong>
                  </div>
                  <div>
                    <span>{ui.time}</span>
                    <strong>{formatTime(getMeetingStart(meeting), locale, meeting.timezone)}</strong>
                  </div>
                  <div>
                    <span>{ui.coach}</span>
                    <strong className="gafa-reservation-summary__coach">
                      <CoachAvatar meeting={meeting} />
                      {getStaffName(meeting, lang)}
                    </strong>
                  </div>
                  <div>
                    <span>{bookedCopy[lang].location}</span>
                    <strong>{meeting.location?.name ?? ui.tbc}</strong>
                  </div>
                  <div>
                    <span>{ui.availability}</span>
                    <strong>{meeting.passed ? ui.finished : availabilityLabel(meeting, lang, locale)}</strong>
                  </div>
                </div>

                {isSignedIn && !meeting.passed ? (
                  contextQuery.isLoading ? (
                    <div className="gafa-payment-choice-skel" aria-busy="true" aria-live="polite">
                      <span className="gafa-sr-only">{ui.checking}</span>
                      <span className="gafa-skeleton gafa-payment-choice-skel__bar" aria-hidden="true" />
                      <span className="gafa-skeleton gafa-payment-choice-skel__bar" aria-hidden="true" />
                    </div>
                  ) : needsPaymentChoice ? (
                    <div className="gafa-payment-choice" role="radiogroup" aria-label={ui.paymentChoice}>
                      <span className="gafa-payment-choice__title">{ui.paymentChoice}</span>
                      {paymentOptions.map((option) => (
                        <label className="gafa-payment-option" key={option.id} data-selected={option.id === selectedOptionId ? "true" : undefined}>
                          <input
                            type="radio"
                            name="gafa-payment-option"
                            checked={option.id === selectedOptionId}
                            onChange={() => setSelectedOptionId(option.id)}
                          />
                          <span className="gafa-payment-option__body">
                            <strong>
                              {option.kind === "membership" ? `${ui.membership}: ` : ""}
                              {option.name}
                            </strong>
                            <span>
                              {option.kind === "credit" && typeof option.remaining === "number"
                                ? ui.credits(option.remaining)
                                : ui.unlimited}
                              {option.expiresAt ? ` · ${ui.expires(formatShortDate(option.expiresAt, locale))}` : ""}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : activeOption ? (
                    <p className="gafa-reservation-hint gafa-reservation-hint--ok">
                      {activeOption.kind === "membership" ? (
                        <>
                          {ui.membership}: <strong>{activeOption.name}</strong>
                        </>
                      ) : (
                        <>
                          {ui.package}: <strong>{activeOption.name}</strong>
                          {typeof activeOption.remaining === "number"
                            ? ` · ${ui.creditsAvailable(activeOption.remaining)}`
                            : ""}
                        </>
                      )}
                    </p>
                  ) : buyToWaitlist ? (
                    <p className="gafa-reservation-hint">
                      {ui.buyWaitlistHint}
                    </p>
                  ) : classFullNoWaitlist ? (
                    <p className="gafa-reservation-hint">
                      {ui.noWaitlist}
                    </p>
                  ) : contextQuery.isError && !soldOut ? (
                    <p className="gafa-reservation-hint">
                      {contextQuery.error instanceof Error
                        ? contextQuery.error.message
                        : ui.checkError}
                    </p>
                  ) : allowGuests && selectedSeats.length > 1 ? (
                    <p className="gafa-reservation-hint">
                      {ui.groupCredits(selectedSeats.length)}
                    </p>
                  ) : (
                    <p className="gafa-reservation-hint">
                      {ui.noCredits} {wideLayout ? ui.pickAndBuy : ui.buyToBook}
                    </p>
                  )
                ) : null}
              </div>

              {needsSeat && seatMap ? (
                <SeatMapInline
                  lang={lang}
                  map={seatMap}
                  selected={selectedSeats}
                  limit={seatLimit}
                  onSelect={handleSeatsChange}
                />
              ) : wideLayout && contextLoading ? (
                <div className="gafa-seatmap-skeleton" aria-hidden="true">
                  <div className="gafa-seatmap-skeleton__legend">
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="gafa-seatmap-skeleton__grid">
                    {Array.from({ length: 18 }).map((_, index) => (
                      <span key={index} style={{ animationDelay: `${(index % 6) * 90}ms` }} />
                    ))}
                  </div>
                </div>
              ) : null}

              {allowGuests && selectedSeats.length > 1 ? (
                <GuestInviteFields
                  lang={lang}
                  seats={selectedSeats}
                  guests={invitedByIndex}
                  onChange={setInvitedByIndex}
                />
              ) : null}

              {joinWaitlistNow ? (
                <p className="gafa-reservation-hint">
                  {ui.joinWaitlistHint}
                </p>
              ) : null}
            </div>

            {flowError ? <p className="gafa-sdk-state gafa-sdk-state--error">{flowError}</p> : null}

            <div className="gafa-reservation-actions">
              {client && !meeting.passed ? (
                <button className="gafa-sdk-button" type="button" disabled={primaryDisabled} onClick={handlePrimary}>
                  {step === "processing"
                    ? joinWaitlistNow
                      ? ui.joining
                      : ui.booking
                    : primaryLabel}
                </button>
              ) : null}
              <button className="gafa-sdk-button gafa-sdk-button--secondary" type="button" onClick={onClose}>
                {ui.browse}
              </button>
            </div>
          </>
        ) : null}

        {step === "done" && result ? (
          <div className="gafa-reservation-success">
            <span className="gafa-reservation-success__icon" aria-hidden="true">
              ✓
            </span>
            <h3>{result.isWaitlist ? ui.onWaitlist : ui.confirmed}</h3>
            <p className="gafa-reservation-success__when">
              {meeting.service?.name ?? meeting.serviceName ?? meeting.name}
              {" · "}
              {formatMeetingDay(meeting, locale)}
              {" · "}
              {formatTime(getMeetingStart(meeting), locale, meeting.timezone)}
            </p>

            {selectedSeats.length || activeOption ? (
              <div className="gafa-reservation-success__card">
                {selectedLabels ? (
                  <p className="gafa-reservation-success__seat">
                    {`${selectedSeats.length > 1 ? ui.yourSpots : ui.yourSpot}: `}
                    <strong>{selectedLabels}</strong>
                  </p>
                ) : null}
                {activeOption ? (
                  <p>
                    {activeOption.kind === "credit" && typeof activeOption.remaining === "number"
                      ? ui.usedPackage(activeOption.name, ui.credits(Math.max(0, activeOption.remaining - seatCount)))
                      : ui.bookedWith(activeOption.name)}
                  </p>
                ) : null}
              </div>
            ) : null}

            <AddToCalendarRow lang={lang} meeting={meeting} seatLabel={selectedLabels || undefined} />

            <button className="gafa-sdk-button gafa-reservation-success__done" type="button" onClick={onClose}>
              {ui.done}
            </button>
          </div>
        ) : null}
      </div>
    </SdkBodyOverlay>
  );
}

/* ------------------------------------------------------- agregar a calendario */

function calendarEventFor(meeting: Meeting, seatLabel?: string, lang: SdkLang = "es") {
  const start = new Date(getMeetingStart(meeting).replace(" ", "T"));
  const durationMinutes = getDurationMinutes(meeting) ?? 60;
  const end = meeting.endsAt ? new Date(meeting.endsAt.replace(" ", "T")) : new Date(start.getTime() + durationMinutes * 60_000);
  const copy = bookedCopy[lang];
  const ui = calendarUiCopy[lang];

  const title = `${meeting.service?.name ?? meeting.serviceName ?? meeting.name}${
    meeting.location?.name ? ` · ${meeting.location.name}` : ""
  }`;
  const detailParts = [
    `${ui.coach}: ${getStaffName(meeting, lang)}`,
    seatLabel ? `${ui.yourSpot}: ${seatLabel}` : null,
    meeting.location?.name ? `${copy.location}: ${meeting.location.name}` : null,
  ].filter(Boolean);

  return {
    start,
    end,
    title,
    description: detailParts.join("\n"),
    location: meeting.location?.name ?? "",
  };
}

/** UTC compacto (20260814T120000Z), el formato que Google y el .ics esperan. */
function toCalendarUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function AddToCalendarRow({ meeting, seatLabel, lang = "es" }: { meeting: Meeting; seatLabel?: string; lang?: SdkLang }) {
  const event = calendarEventFor(meeting, seatLabel, lang);

  const googleUrl =
    "https://calendar.google.com/calendar/render?action=TEMPLATE" +
    `&text=${encodeURIComponent(event.title)}` +
    `&dates=${toCalendarUtc(event.start)}/${toCalendarUtc(event.end)}` +
    `&details=${encodeURIComponent(event.description)}` +
    `&location=${encodeURIComponent(event.location)}`;

  const outlookUrl =
    "https://outlook.live.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent" +
    `&subject=${encodeURIComponent(event.title)}` +
    `&startdt=${encodeURIComponent(event.start.toISOString())}` +
    `&enddt=${encodeURIComponent(event.end.toISOString())}` +
    `&body=${encodeURIComponent(event.description)}` +
    `&location=${encodeURIComponent(event.location)}`;

  function downloadIcs() {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Buq//SDK v2//ES",
      "BEGIN:VEVENT",
      `UID:buq-reserva-${meeting.id}@buq.mx`,
      `DTSTAMP:${toCalendarUtc(new Date())}`,
      `DTSTART:${toCalendarUtc(event.start)}`,
      `DTEND:${toCalendarUtc(event.end)}`,
      `SUMMARY:${escapeIcsText(event.title)}`,
      `DESCRIPTION:${escapeIcsText(event.description)}`,
      `LOCATION:${escapeIcsText(event.location)}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "reserva.ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="gafa-addtocal">
      <span className="gafa-addtocal__title">{calendarUiCopy[lang].addToCalendar}</span>
      <div className="gafa-addtocal__row">
        <a className="gafa-addtocal__button" href={googleUrl} target="_blank" rel="noreferrer">
          <GoogleCalIcon />
          Google
        </a>
        {/* Apple abre el .ics directo en Calendario (iOS/macOS). */}
        <button className="gafa-addtocal__button" type="button" onClick={downloadIcs}>
          <AppleIcon />
          Apple
        </button>
        <a className="gafa-addtocal__button" href={outlookUrl} target="_blank" rel="noreferrer">
          <OutlookIcon />
          Outlook
        </a>
        <button className="gafa-addtocal__button" type="button" onClick={downloadIcs}>
          <DownloadIcon />
          .ics
        </button>
      </div>
    </div>
  );
}

function GoogleCalIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.89-1.74 2.98-4.3 2.98-7.33Z"
        fill="currentColor"
        opacity="0.9"
      />
      <path
        d="M12 21.6c2.7 0 4.96-.9 6.62-2.42l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.06v2.6A9.99 9.99 0 0 0 12 21.6Z"
        fill="currentColor"
        opacity="0.65"
      />
      <path
        d="M6.41 13.5a6 6 0 0 1 0-3.83V7.06H3.06a10 10 0 0 0 0 8.97l3.35-2.53Z"
        fill="currentColor"
        opacity="0.45"
      />
      <path
        d="M12 6.55c1.47 0 2.78.5 3.82 1.5l2.86-2.87A9.6 9.6 0 0 0 12 2.4a9.99 9.99 0 0 0-8.94 5.53l3.35 2.6C7.2 8.31 9.4 6.55 12 6.55Z"
        fill="currentColor"
        opacity="0.8"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 12.9c-.03-2.66 2.17-3.94 2.27-4-1.24-1.81-3.16-2.06-3.84-2.09-1.63-.17-3.19.96-4.02.96-.83 0-2.11-.94-3.47-.91-1.78.03-3.43 1.04-4.35 2.64-1.86 3.22-.48 7.98 1.33 10.59.88 1.28 1.93 2.71 3.31 2.66 1.33-.05 1.83-.86 3.44-.86s2.06.86 3.47.83c1.43-.02 2.34-1.3 3.21-2.58 1.01-1.48 1.43-2.92 1.45-2.99-.03-.01-2.78-1.07-2.8-4.25ZM13.72 5.06c.73-.89 1.23-2.13 1.09-3.36-1.06.04-2.34.7-3.1 1.59-.68.79-1.28 2.05-1.12 3.26 1.18.09 2.4-.6 3.13-1.49Z" />
    </svg>
  );
}

function OutlookIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="5.5" width="12" height="13" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <ellipse cx="8.5" cy="12" rx="2.6" ry="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M15 9h5.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H15" stroke="currentColor" strokeWidth="1.8" />
      <path d="m15.5 10 3 2.4a1 1 0 0 0 1.2 0l1.8-1.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.5v11m0 0 4.2-4.2M12 14.5 7.8 10.3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4.5 19.5h15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Foto del coach; si no hay (o no carga) no pinta nada, sin circulo roto. */
function CoachAvatar({ meeting }: { meeting: Meeting }) {
  return <RemoteImage src={meeting.staff?.photoUrl} size={34} gravity="face" alt="" aria-hidden="true" />;
}

function SeatImage({
  src,
  width,
  className,
  style,
}: {
  src?: string | null;
  width: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <RemoteImage
      src={src}
      width={width}
      fit="scale-down"
      whenUnavailable="original"
      className={className}
      style={style}
      alt=""
    />
  );
}

function GuestInviteFields({
  lang,
  seats,
  guests,
  onChange,
}: {
  lang: SdkLang;
  seats: SeatMapObject[];
  guests: Record<number, InvitedGuest>;
  onChange(next: Record<number, InvitedGuest>): void;
}) {
  const [open, setOpen] = useState(false);
  const ui = calendarUiCopy[lang];
  const auth = authCopy[lang];
  const [draft, setDraft] = useState<Record<number, InvitedGuest>>({});
  const guestSeats = seats.slice(1);
  const count = guestSeats.length;
  const names = guestSeats
    .map((_, offset) => (guests[offset + 1]?.name ?? "").trim())
    .filter(Boolean)
    .map((name) => name.split(/\s+/)[0]);
  const shown = names.slice(0, 2);
  const extra = count - shown.length;
  const label = ui.guestCount(count);
  const summary = shown.length ? `${label} · ${shown.join(", ")}${extra > 0 ? ` +${extra}` : ""}` : label;
  const draftBad = guestsHaveInvalidEmail(draft);

  function openPopup() {
    setDraft({ ...guests });
    setOpen(true);
  }
  function patch(index: number, field: keyof InvitedGuest, value: string) {
    setDraft((prev) => {
      const current = prev[index] ?? { name: "", email: "" };
      return { ...prev, [index]: { ...current, [field]: value } };
    });
  }
  function save() {
    if (draftBad) return;
    onChange(draft);
    setOpen(false);
  }

  return (
    <div className="gafa-reservation-guests">
      <button type="button" className="gafa-reservation-guests__pill" onClick={openPopup}>
        <span className="gafa-reservation-guests__text">
          {shown.length ? `${summary} · ${ui.edit}` : ui.addGuests(count)}
        </span>
      </button>
      {open ? (
        <div
          className="gafa-guests-popup__backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className="gafa-guests-popup" role="dialog" aria-modal="true" aria-label={ui.guests}>
            <div className="gafa-guests-popup__head">
              <p className="gafa-guests-popup__title">{ui.optionalGuests}</p>
              <p className="gafa-guests-popup__hint">{ui.guestHint}</p>
            </div>
            <div className="gafa-guests-popup__list">
              {guestSeats.map((seat, offset) => {
                const index = offset + 1;
                const guest = draft[index] ?? { name: "", email: "" };
                const emailBad =
                  Boolean(guest.email.trim()) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email.trim());
                return (
                  <div className="gafa-guests-popup__row" key={seat.id}>
                    <span className="gafa-guests-popup__seat">{seat.label || index + 1}</span>
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder={auth.firstName}
                      aria-label={`${auth.firstName} · ${bookedCopy[lang].spot(seat.label || String(index + 1))}`}
                      value={guest.name}
                      onChange={(event) => patch(index, "name", event.target.value)}
                    />
                    <input
                      type="email"
                      autoComplete="off"
                      placeholder={auth.email}
                      aria-label={`${auth.email} · ${bookedCopy[lang].spot(seat.label || String(index + 1))}`}
                      value={guest.email}
                      aria-invalid={emailBad || undefined}
                      onChange={(event) => patch(index, "email", event.target.value)}
                    />
                  </div>
                );
              })}
            </div>
            <div className="gafa-guests-popup__actions">
              <button type="button" className="gafa-sdk-button gafa-sdk-button--secondary" onClick={() => setOpen(false)}>
                {bookedCopy[lang].cancel}
              </button>
              <button type="button" className="gafa-sdk-button" disabled={draftBad} onClick={save}>
                {ui.save}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Mapa de salon inline (mismo paso que el detalle). Usa las imagenes de spot
 * que la marca sube en gafa.fit: vacio / ocupado / elegido. Sin imagen, cae a
 * los circulos con estilo del tema.
 */
function SeatMapInline({
  lang,
  map,
  selected,
  limit,
  onSelect,
}: {
  lang: SdkLang;
  map: SeatMap;
  selected: SeatMapObject[];
  limit: number;
  onSelect(seats: SeatMapObject[]): void;
}) {
  // La leyenda usa las MISMAS imagenes de la marca que el mapa: nuestros
  // circulos genericos mentian (en Fitspin el gris es disponible, no ocupado).
  const ui = calendarUiCopy[lang];
  const sample = map.objects.find((seat) => seat.type === "public" && seat.image);

  return (
    <div className="gafa-seatmap">
      <div className="gafa-seatmap__legend">
        <span>
          {sample?.image ? <SeatImage src={sample.image} width={18} /> : <i className="gafa-seatmap__dot" />} {calendarCopy[lang].available}
        </span>
        <span>
          {sample?.imageDisabled ? (
            <SeatImage src={sample.imageDisabled} width={18} />
          ) : (
            <i className="gafa-seatmap__dot gafa-seatmap__dot--taken" />
          )}{" "}
          {ui.taken}
        </span>
        <span>
          {sample?.imageSelected ? (
            <SeatImage src={sample.imageSelected} width={18} />
          ) : (
            <i className="gafa-seatmap__dot gafa-seatmap__dot--selected" />
          )}{" "}
          {limit > 1 ? ui.yourSpots : ui.yourSpot}
        </span>
      </div>

      {/* El mapa puede ser mas grande que la pantalla: scroll controlado SOLO
          aqui, con lugares de tamano tocable (nunca se encogen). */}
      <div className="gafa-seatmap__scroll">
        <div
          className="gafa-seatmap__grid"
          role="listbox"
          aria-multiselectable={limit > 1 ? true : undefined}
          aria-label={ui.roomSpots}
          style={
            {
              // minmax(44px, 1fr): los lugares crecen para llenar el ancho
              // disponible (salones chicos ya no se ven diminutos) pero nunca
              // bajan del tamano tocable; si no caben, scrollea el contenedor.
              gridTemplateColumns: `repeat(${map.columns}, minmax(44px, 1fr))`,
              "--gafa-seat-cols": map.columns,
              "--gafa-seat-rows": map.rows,
            } as CSSProperties
          }
        >
        {map.objects.map((seat) => {
          const style: CSSProperties = {
            gridColumn: `${seat.column + 1} / span ${seat.width}`,
            gridRow: `${seat.row + 1} / span ${seat.height}`,
          };

          if (seat.type !== "public") {
            // Objetos decorativos (coach, bocinas...): con su imagen si existe.
            return seat.image ? (
              <SeatImage
                className="gafa-seatmap__fixture-img"
                key={seat.id}
                src={seat.image}
                width={44}
                style={style}
              />
            ) : (
              <div className="gafa-seatmap__fixture" key={seat.id} style={style} title={seat.type}>
                {seat.type === "coach" ? "COACH" : ""}
              </div>
            );
          }

          const disabled = seat.isBlocked || seat.isOccupied;
          const isSelected = selected.some((item) => item.id === seat.id);
          const stateImage = disabled
            ? seat.imageDisabled || seat.image
            : isSelected
              ? seat.imageSelected || seat.image
              : seat.image;

          return (
            <button
              key={seat.id}
              type="button"
              className="gafa-seatmap__seat"
              style={style}
              role="option"
              aria-selected={isSelected}
              aria-label={bookedCopy[lang].spot(seat.label)}
              data-taken={disabled ? "true" : undefined}
              data-selected={isSelected ? "true" : undefined}
              data-has-image={stateImage ? "true" : undefined}
              disabled={disabled}
              onClick={() => onSelect(toggleSeatSelection(selected, seat, limit))}
            >
              {stateImage ? <SeatImage src={stateImage} width={44} /> : null}
              <span className="gafa-seatmap__seat-label">{seat.label}</span>
            </button>
          );
        })}
        </div>
      </div>
    </div>
  );
}

/**
 * Login/registro DENTRO del flujo de reserva. El overlay vive en
 * `document.body` (no en el calendario): si no, Elementor lo centra solo
 * en la seccion de horarios.
 */
function ReservationAuthGate({
  lang,
  client,
  captcha,
  meeting,
  locale,
  brandSlug,
  onClose,
  onAuthenticated,
}: {
  lang: SdkLang;
  client: GafaClient;
  captcha?: CaptchaProvider;
  meeting: Meeting;
  locale: string;
  brandSlug: string;
  onClose: () => void;
  onAuthenticated: () => void;
}) {
  const ui = calendarUiCopy[lang];
  const [authStage, setAuthStage] = useState<AuthStage>("login");
  const titles: Record<AuthStage, string> = {
    login: ui.loginTitle,
    register: ui.registerTitle,
    "password-recovery": ui.recoverTitle,
    "password-reset": ui.resetTitle,
  };

  return (
    <SdkBodyOverlay
      className="gafa-reservation-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reservation-auth-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="gafa-reservation-sheet">
        <button className="gafa-reservation-close" type="button" aria-label={bookedCopy[lang].close} onClick={onClose}>
          <CloseIcon />
        </button>

        <div className="gafa-reservation-hero" data-auth="true">
          <StudioLogo client={client} brandSlug={brandSlug} alt="" />
          <span className="gafa-eyebrow">{ui.almostReady}</span>
          <h3 id="reservation-auth-title">{titles[authStage]}</h3>
          <p className="gafa-reservation-auth-meta">
            <span>{meeting.name}</span>
            <span>
              {formatMeetingDay(meeting, locale)} · {formatTime(getMeetingStart(meeting), locale, meeting.timezone)}
            </span>
          </p>
        </div>

        {/* El titulo de arriba es el unico del paso: el AuthWidget va sin header. */}
        <AuthWidget
          client={client}
          captcha={captcha}
          brandSlug={brandSlug}
          language={lang}
          locale={locale}
          initialView="login"
          hideHeader
          onStageChange={setAuthStage}
          onAuthenticated={onAuthenticated}
        />
      </div>
    </SdkBodyOverlay>
  );
}

/**
 * La hora se muestra en la zona de la SEDE, no en la del visitante: alguien que
 * reserva desde otro pais tiene que ver "8:00 am" igual que en la recepcion.
 * La API manda la zona por reunion; si falta, se cae a la del navegador.
 */
function formatTime(value: string, locale: string, timeZone?: string) {
  return new Intl.DateTimeFormat(locale, {
    // En inglés "7:00 AM", sin el cero inicial; el resto de idiomas no cambia.
    hour: locale.toLowerCase().startsWith("en") ? "numeric" : "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(value.replace(" ", "T")));
}

function formatMeetingDay(meeting: Meeting, locale: string) {
  const date = new Date(getMeetingStart(meeting).replace(" ", "T"));
  return formatCalendarDay(date, locale, meeting.timezone ?? meeting.location?.brand?.timeZone);
}

function formatBookedMeetingMeta(meeting: Meeting, locale: string): string {
  const start = getMeetingStart(meeting);
  const timeZone = meeting.timezone ?? meeting.location?.brand?.timeZone;
  const day = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone,
  }).format(new Date(start.replace(" ", "T")));
  const time = formatTime(start, locale, timeZone);
  return `${day} · ${time}`;
}

function formatShortDate(value: string, locale: string) {
  const date = new Date(value.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function getMeetingStart(meeting: Meeting): string {
  return meeting.startsAt ?? meeting.start ?? meeting.startTime ?? new Date().toISOString();
}

function getStaffName(meeting: Meeting, lang: SdkLang): string {
  return staffLabel(meeting.staff) ?? meeting.staffName ?? calendarUiCopy[lang].coachTbc;
}

function getMeetingBrandSlug(meeting: Meeting, activeBrand?: Brand): string {
  const brandSlug = meeting.location?.brand?.slug ?? meeting.brandSlug ?? activeBrand?.slug;

  if (!brandSlug) {
    throw new Error("No se encontro la marca para abrir la reserva.");
  }

  return brandSlug;
}

function getMeetingLocationSlug(meeting: Meeting, activeLocation?: Location): string {
  const locationSlug = meeting.location?.slug ?? meeting.locationSlug ?? activeLocation?.slug;

  if (!locationSlug) {
    throw new Error("No se encontro la ubicacion para abrir la reserva.");
  }

  return locationSlug;
}

function availabilityLevel(available: number, capacity: number): "green" | "yellow" | "red" {
  if (capacity <= 0) return "red";
  const freeRatio = available / capacity;
  if (freeRatio >= 0.7) return "green";
  if (freeRatio >= 0.3) return "yellow";
  return "red";
}

function AvailabilityPill({ meeting, lang, locale }: { meeting: Meeting; lang: SdkLang; locale: string }) {
  const { available, capacity } = meetingCapacity(meeting);
  const state = meeting.isReserved ? "reserved" : showsWaitlistPill(meeting) ? "waitlist" : isSoldOut(meeting) ? "sold-out" : undefined;
  const level = !state && available != null && capacity != null ? availabilityLevel(available, capacity) : undefined;

  return (
    <span className={state ? `gafa-availability-pill gafa-availability-pill--${state}` : "gafa-availability-pill"} data-level={level}>
      {availabilityLabel(meeting, lang, locale)}
    </span>
  );
}

function applyLocalMeetingFilters<T extends Meeting>(
  meetings: T[],
  filters: Pick<CalendarFiltersState, "serviceIds" | "staffIds"> & { serviceName?: string },
): T[] {
  return meetings.filter((meeting) => {
    if (
      !meetingMatchesService(meeting, {
        serviceIds: filters.serviceIds ?? undefined,
        serviceName: filters.serviceName,
      })
    ) {
      return false;
    }

    if (filters.staffIds && filters.staffIds.length > 0) {
      const staffId = meeting.staff?.id ?? (meeting.staffId != null ? Number(meeting.staffId) : undefined);
      if (staffId == null || !filters.staffIds.includes(Number(staffId))) return false;
    }

    return true;
  });
}

function mergeMissingFilterOptions<T extends { id: number; name: string }>(
  options: T[],
  selectedIds: number[],
  missingLabel: string,
): Array<T | { id: number; name: string }> {
  const missing = selectedIds.filter((id) => !options.some((option) => option.id === id));
  if (missing.length === 0) return options;
  return [...options, ...missing.map((id) => ({ id, name: missingLabel }))];
}

function findActiveBrand(brands: Brand[], selectedSlug?: string, defaultId?: number): Brand | undefined {
  if (selectedSlug) {
    return brands.find((brand) => brand.slug === selectedSlug);
  }

  if (defaultId) {
    return brands.find((brand) => brand.id === defaultId);
  }

  return brands[0];
}

type BookableLocationsResult = {
  locations: Location[];
  horizonMeetings: Meeting[];
  /** Ventana pedida por sede: permite reutilizar el horizonte sin otro request. */
  windows: HorizonWindows;
};

/** Clave estable para agrupar sedes homónimas entre marcas (Cancún / Cancun). */
function locationNameKey(name: string): string {
  return name
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function meetingDayIso(meeting: Meeting): string | null {
  return meetingDateKey(getMeetingStart(meeting), meeting.timezone);
}

/** Día cerrado: ya pasó, o todas las clases de hoy están Finalizada. */
function weekDayHasEnded(
  iso: string,
  todayIso: string,
  meetings: Meeting[],
  locationIds: Set<number>,
): boolean {
  if (iso < todayIso) return true;
  if (iso > todayIso) return false;
  const dayMeetings = meetings.filter((meeting) => {
    if (locationIds.size > 0) {
      const locationId = meeting.location?.id;
      if (locationId == null || !locationIds.has(locationId)) return false;
    }
    return meetingDayIso(meeting) === iso;
  });
  return dayMeetings.length > 0 && dayMeetings.every((meeting) => Boolean(meeting.passed));
}

function dayHasBookableMeetings(
  meetings: Meeting[],
  locationIds: Set<number>,
  dayIso: string,
): boolean {
  return meetings.some((meeting) => {
    if (meeting.passed) return false;
    if (locationIds.size > 0) {
      const locationId = meeting.location?.id;
      if (locationId == null || !locationIds.has(locationId)) return false;
    }
    return meetingDayIso(meeting) === dayIso;
  });
}

function toOptionalNumber(value: string): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function demoMeetings(range: DateRange): Meeting[] {
  const first = parseIsoDate(range.from);
  first.setHours(8, 0, 0, 0);

  const second = addDays(parseIsoDate(range.from), 1);
  second.setHours(18, 30, 0, 0);

  return [
    {
      id: 1,
      name: "Functional Training",
      startsAt: first.toISOString(),
      durationMinutes: 50,
      available: 6,
      capacity: 14,
      location: demoLocations()[0],
      staff: {
        id: 1,
        name: "Coach Demo",
        photoUrl:
          "https://buqstorage.blob.core.windows.net/buq-imagenes/public/prod-server/80/applibreriascatalogtablesbrandcatalogstaff/2847/picture_web.jpg",
      },
      service: { id: 1, name: "Training" },
      description:
        "Trae toalla y zapatos de indoor. Esta clase es de alta intensidad — si es tu primera vez, avísale al coach.",
      availability: "available",
    },
    {
      id: 2,
      name: "Yoga Flow",
      startsAt: second.toISOString(),
      durationMinutes: 45,
      available: 0,
      capacity: 12,
      location: demoLocations()[0],
      staff: { id: 2, name: "Coach Wellness" },
      service: { id: 2, name: "Yoga" },
      availability: "waitlist",
      waitlistAvailable: true,
    },
  ];
}

function demoBrands(): Brand[] {
  return [{ id: 1, name: "Demo Studio", slug: "demo-studio" }];
}

function demoLocations(): Location[] {
  return [{ id: 1, name: "Roma Norte", slug: "roma-norte", brandSlug: "demo-studio" }];
}

function demoServices(): Service[] {
  return [
    { id: 1, name: "Training", durationMinutes: 50 },
    { id: 2, name: "Yoga", durationMinutes: 45 },
  ];
}

function demoStaff(): StaffMember[] {
  return [
    { id: 1, name: "Coach Demo" },
    { id: 2, name: "Coach Wellness" },
  ];
}
