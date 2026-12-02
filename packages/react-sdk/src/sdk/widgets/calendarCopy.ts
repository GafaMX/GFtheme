import { isSoldOut, meetingCapacity, offersWaitlist } from "../client/meetingAvailability";
import type { Meeting } from "../client/types";
import { bookedCopy, type SdkLang } from "./bookedMeeting";

export const calendarCopy = {
  es: {
    available: "Disponible",
    full: "Llena",
    waitlist: "Lista de espera",
    spots: (count: string, single: boolean) => `${count} ${single ? "lugar" : "lugares"}`,
    remaining: (count: string, single: boolean) => `${single ? "Queda" : "Quedan"} ${count}`,
    info: "Información de la clase",
  },
  en: {
    available: "Available",
    full: "Full",
    waitlist: "Waitlist",
    spots: (count: string, single: boolean) => `${count} ${single ? "spot" : "spots"}`,
    remaining: (count: string) => `${count} left`,
    info: "Class information",
  },
  fr: {
    available: "Disponible",
    full: "Complet",
    waitlist: "Liste d’attente",
    spots: (count: string, single: boolean) => `${count} ${single ? "place" : "places"}`,
    remaining: (count: string, single: boolean) => `Il reste ${count} ${single ? "place" : "places"}`,
    info: "Informations sur le cours",
  },
};

export function availabilityLabel(meeting: Meeting, lang: SdkLang, locale: string): string {
  const copy = calendarCopy[lang];
  if (meeting.isReserved) return bookedCopy[lang].booked;
  if (offersWaitlist(meeting)) return copy.waitlist;
  if (isSoldOut(meeting)) return copy.full;

  const { available, capacity } = meetingCapacity(meeting);
  if (available == null) return copy.available;

  const count = new Intl.NumberFormat(locale).format(available);
  return capacity != null && available < capacity
    ? copy.remaining(count, available === 1)
    : copy.spots(count, available === 1);
}

export function formatCalendarDay(date: Date, locale: string, timeZone?: string): string {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone });
  if (!locale.startsWith("es")) return formatter.format(date);

  const parts = formatter.formatToParts(date);
  const weekday = parts.find(({ type }) => type === "weekday")!.value.replace(/\.$/, "");
  const day = parts.find(({ type }) => type === "day")!.value;
  const month = parts.find(({ type }) => type === "month")!.value.replace(/\.$/, "");
  return `${weekday.charAt(0).toLocaleUpperCase(locale)}${weekday.slice(1)} ${day} de ${month}`;
}
