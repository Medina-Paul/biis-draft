/**
 * Date and time rules for blotter records, shared by the Encode Blotter form
 * and the server so the form cannot be bypassed.
 *
 * "Today" and "now" are always Philippine time (Asia/Manila), never UTC or the
 * device's own time zone.
 */

export const PH_TIME_ZONE = "Asia/Manila";

export const BLOTTER_DATE_MESSAGES = {
  filedRequired: "Filing date is required.",
  filedInvalid: "Enter a valid date filed.",
  filedFuture: "Date filed cannot be in the future.",
  incidentRequired: "Incident date is required.",
  incidentInvalid: "Enter a valid incident date.",
  incidentFuture: "Incident date cannot be in the future.",
  incidentAfterFiled: "Incident date cannot be later than the date filed.",
  timeRequired: "Incident time is required.",
  timeInvalid: "Enter a valid incident time.",
  timeFuture: "Incident time cannot be in the future.",
} as const;

export interface BlotterDateFields {
  dateFiled: string; // YYYY-MM-DD
  incidentDate: string; // YYYY-MM-DD
  incidentTime: string; // HH:MM (24-hour)
}

export type BlotterDateErrors = Partial<Record<keyof BlotterDateFields, string>>;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24H = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30 and 2026-1-5). */
export function isValidIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** True for a 24-hour time written as HH:MM. */
export function isValidTime24h(value: string): boolean {
  return TIME_24H.test(value);
}

/** Current Philippine date (YYYY-MM-DD) and time (HH:MM, 24-hour). */
export function getManilaNow(now: Date = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PH_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  // Some engines report midnight as "24"; normalise it.
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${hour}:${get("minute")}`,
  };
}

/**
 * Checks the three dates against Philippine "today" and "now".
 * Returns an object with one message per failing field; empty when everything is valid.
 * Dates are compared as zero-padded strings, which sorts the same as real dates.
 */
export function validateBlotterDates(
  fields: BlotterDateFields,
  now: Date = new Date()
): BlotterDateErrors {
  const { date: today, time: nowTime } = getManilaNow(now);
  const dateFiled = fields.dateFiled.trim();
  const incidentDate = fields.incidentDate.trim();
  const incidentTime = fields.incidentTime.trim();
  const errors: BlotterDateErrors = {};

  const filedValid = isValidIsoDate(dateFiled);
  const incidentValid = isValidIsoDate(incidentDate);

  if (!dateFiled) errors.dateFiled = BLOTTER_DATE_MESSAGES.filedRequired;
  else if (!filedValid) errors.dateFiled = BLOTTER_DATE_MESSAGES.filedInvalid;
  else if (dateFiled > today) errors.dateFiled = BLOTTER_DATE_MESSAGES.filedFuture;

  if (!incidentDate) errors.incidentDate = BLOTTER_DATE_MESSAGES.incidentRequired;
  else if (!incidentValid) errors.incidentDate = BLOTTER_DATE_MESSAGES.incidentInvalid;
  else if (incidentDate > today) errors.incidentDate = BLOTTER_DATE_MESSAGES.incidentFuture;
  else if (filedValid && incidentDate > dateFiled)
    errors.incidentDate = BLOTTER_DATE_MESSAGES.incidentAfterFiled;

  if (!incidentTime) errors.incidentTime = BLOTTER_DATE_MESSAGES.timeRequired;
  else if (!isValidTime24h(incidentTime)) errors.incidentTime = BLOTTER_DATE_MESSAGES.timeInvalid;
  else if (incidentValid && incidentDate === today && incidentTime > nowTime)
    errors.incidentTime = BLOTTER_DATE_MESSAGES.timeFuture;

  return errors;
}
