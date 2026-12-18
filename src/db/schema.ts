import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type {
  AddressParts,
  AuditLogEntry,
  CaseStatus,
  CaseUpdate,
  ReadinessChecklist,
  StatusHistoryItem,
  ThresholdRule,
  TriageTrack,
  UserRole,
  VerificationStatus,
} from "@/lib/types";

export const staffProfiles = pgTable("staff_profiles", {
  userId: text("user_id").primaryKey(),
  email: text("email").notNull().unique(),
  fullName: text("full_name").notNull(),
  role: text("role").$type<UserRole>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const blotterEntries = pgTable(
  "blotter_entries",
  {
    id: text("id").primaryKey(),
    entryNo: text("entry_no").notNull().unique(),
    logbookRef: text("logbook_ref").notNull(),
    dateFiled: text("date_filed").notNull(),
    complainantName: text("complainant_name").notNull(),
    age: integer("age"),
    sex: text("sex").notNull(),
    civilStatus: text("civil_status").notNull(),
    complainantAddress: text("complainant_address").notNull(),
    complainantContact: text("complainant_contact").notNull(),
    respondentName: text("respondent_name").notNull(),
    isUnidentified: boolean("is_unidentified").notNull().default(false),
    respondentAddress: text("respondent_address").notNull().default(""),
    respondentContact: text("respondent_contact").notNull().default(""),
    respondentIsResident: boolean("respondent_is_resident").notNull().default(false),
    incidentDate: text("incident_date").notNull(),
    incidentTime: text("incident_time").notNull(),
    placeOfIncident: text("place_of_incident").notNull(),
    locationZone: text("location_zone").notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    natureOfComplaint: text("nature_of_complaint").notNull(),
    statementOfComplaint: text("statement_of_complaint").notNull(),
    withinJurisdiction: boolean("within_jurisdiction").notNull().default(true),
    triageTrack: text("triage_track").$type<TriageTrack>().notNull().default("Lupon"),
    status: text("status").$type<CaseStatus>().notNull().default("Pending"),
    referredTo: text("referred_to"),
    sourceMode: text("source_mode").$type<"manual" | "ocr_assisted">().notNull().default("manual"),
    scanImageDataUrl: text("scan_image_data_url"),
    scanObjectKey: text("scan_object_key"),
    verificationStatus: text("verification_status")
      .$type<VerificationStatus>()
      .notNull()
      .default("Verified"),
    verifiedBy: text("verified_by"),
    verifiedAt: text("verified_at"),
    complainantAddressParts: jsonb("complainant_address_parts").$type<AddressParts>(),
    respondentAddressParts: jsonb("respondent_address_parts").$type<AddressParts>(),
    placeOfIncidentParts: jsonb("place_of_incident_parts").$type<AddressParts>(),
    addressNeedsReview: boolean("address_needs_review"),
    isLocked: boolean("is_locked").notNull().default(false),
    lockedAt: text("locked_at"),
    encodedBy: text("encoded_by").notNull(),
    encodedById: text("encoded_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("blotter_status_idx").on(table.status),
    index("blotter_zone_idx").on(table.locationZone),
    index("blotter_verification_idx").on(table.verificationStatus),
  ]
);

export const caseUpdates = pgTable(
  "case_updates",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => blotterEntries.id, { onDelete: "cascade" }),
    timestamp: text("timestamp").notNull(),
    author: text("author").notNull(),
    authorRole: text("author_role").$type<UserRole>().notNull(),
    updateType: text("update_type").$type<CaseUpdate["updateType"]>().notNull(),
    notes: text("notes").notNull(),
  },
  (table) => [index("case_updates_entry_idx").on(table.entryId)]
);

export const statusHistory = pgTable(
  "status_history",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => blotterEntries.id, { onDelete: "cascade" }),
    timestamp: text("timestamp").notNull(),
    actor: text("actor").notNull(),
    role: text("role").$type<UserRole>().notNull(),
    kind: text("kind").$type<StatusHistoryItem["kind"]>().notNull(),
    fromValue: text("from_value").notNull(),
    toValue: text("to_value").notNull(),
    referredTo: text("referred_to"),
    reason: text("reason").notNull(),
  },
  (table) => [index("status_history_entry_idx").on(table.entryId)]
);

export const correctionRecords = pgTable(
  "correction_records",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => blotterEntries.id, { onDelete: "cascade" }),
    timestamp: text("timestamp").notNull(),
    actor: text("actor").notNull(),
    role: text("role").$type<UserRole>().notNull(),
    field: text("field").notNull(),
    fieldLabel: text("field_label").notNull(),
    previousValue: text("previous_value").notNull(),
    newValue: text("new_value").notNull(),
    reason: text("reason").notNull(),
  },
  (table) => [index("correction_records_entry_idx").on(table.entryId)]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    timestamp: text("timestamp").notNull(),
    actor: text("actor").notNull(),
    actorId: text("actor_id"),
    role: text("role").$type<UserRole>().notNull(),
    action: text("action").$type<AuditLogEntry["action"]>().notNull(),
    entityId: text("entity_id").notNull(),
    details: text("details").notNull(),
  },
  (table) => [
    index("audit_logs_timestamp_idx").on(table.timestamp),
    index("audit_logs_action_idx").on(table.action),
  ]
);

export const systemSettings = pgTable("system_settings", {
  id: text("id").primaryKey().default("default"),
  heatmapEnabled: boolean("heatmap_enabled").notNull().default(true),
  ocrEnabled: boolean("ocr_enabled").notNull().default(true),
  readiness: jsonb("readiness").$type<ReadinessChecklist>().notNull(),
  threshold: jsonb("threshold").$type<ThresholdRule>().notNull(),
  lastBackupAt: text("last_backup_at").notNull(),
});
