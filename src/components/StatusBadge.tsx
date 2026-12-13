import type { CaseStatus, TriageTrack } from "@/lib/types";

const STATUS_STYLES: Record<CaseStatus, string> = {
  Active: "bg-[#EBF4FC] text-[#0F4C81] border-[#1E73BE]",
  "Under Mediation": "bg-[#FEF6E7] text-[#92400E] border-[#D97706]",
  Settled: "bg-[#ECFDF3] text-[#166534] border-[#16A34A]",
  "Endorsed to PNP": "bg-[#FCECF2] text-[#9B1C48] border-[#C24470]",
  "Referred External": "bg-[#F3F4F6] text-[#374151] border-[#6B7280]",
  "CFA Issued": "bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]",
  Closed: "bg-[#F1F5F9] text-[#334155] border-[#94A3B8]",
  Voided: "bg-[#111318] text-[#FFFFFF] border-[#111318] line-through",
};

const TRACK_STYLES: Record<TriageTrack, string> = {
  "Bantay Bayan": "bg-[#EEF6FB] text-[#002366] border-[#6EC1E4]",
  Lupon: "bg-[#F4F6FA] text-[#002366] border-[#002366]",
  "PNP Endorsement": "bg-[#FDF2F6] text-[#9B1C48] border-[#C24470]",
  "External Referral": "bg-[#F8FAFC] text-[#475569] border-[#94A3B8]",
};

export function StatusBadge({ status }: { status: CaseStatus }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider border ${
        STATUS_STYLES[status] ?? "bg-gray-100 text-gray-800 border-gray-400"
      }`}
    >
      {status}
    </span>
  );
}

export function TrackBadge({ track }: { track: TriageTrack }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider border ${
        TRACK_STYLES[track] ?? "bg-gray-100 text-gray-800 border-gray-400"
      }`}
    >
      {track}
    </span>
  );
}
