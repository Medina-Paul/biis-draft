import { COMPLAINT_CATEGORIES, MALAMIG_ZONES } from "@/lib/malamig-zones";

export interface ExtractedBlotterDraft {
  logbookRef?: string;
  dateFiled?: string;
  complainantName?: string;
  age?: string;
  sex?: string;
  civilStatus?: string;
  complainantStreet?: string;
  complainantHouseUnit?: string;
  complainantContact?: string;
  respondentName?: string;
  respondentStreet?: string;
  respondentHouseUnit?: string;
  respondentContact?: string;
  incidentDate?: string;
  incidentTime?: string;
  placeStreet?: string;
  placeHouseUnit?: string;
  locationZone?: string;
  natureOfComplaint?: string;
  statementOfComplaint?: string;
}

export async function extractBlotterWithNeonAi(params: {
  imageDataUrl: string;
}): Promise<
  | { ok: true; draft: ExtractedBlotterDraft; model: string }
  | { ok: false; code: "NOT_CONFIGURED" | "NO_CREDITS" | "EXTRACTION_FAILED"; error: string; recoveryUrl?: string }
> {
  const baseUrl = process.env.NEON_AI_GATEWAY_BASE_URL;
  const token = process.env.NEON_AI_GATEWAY_TOKEN;

  if (!baseUrl || !token) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      error: "Neon AI Gateway is not configured in environment variables.",
    };
  }

  const model = process.env.NEON_OCR_MODEL || "gemini-2.5-flash";
  const systemPrompt = `You extract handwritten or printed Barangay Malamig (Mandaluyong City) blotter form fields into strict JSON.
Return ONLY a JSON object (no markdown fences) with any of these optional string keys:
logbookRef, dateFiled (YYYY-MM-DD), complainantName, age, sex ("Male"|"Female"), civilStatus ("Single"|"Married"|"Widowed"|"Separated"), complainantStreet, complainantHouseUnit, complainantContact (09XX-XXX-XXXX), respondentName, respondentStreet, respondentHouseUnit, respondentContact, incidentDate (YYYY-MM-DD), incidentTime (HH:MM 24h), placeStreet, placeHouseUnit, locationZone, natureOfComplaint, statementOfComplaint.
Prefer natureOfComplaint from: ${COMPLAINT_CATEGORIES.join(", ")}.
Prefer locationZone from: ${MALAMIG_ZONES.map((z) => z.name).join(", ")}.
Never invent facts not visible in the image.`;

  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Extract the Barangay Malamig blotter form fields from this scanned image as JSON.",
              },
              {
                type: "image_url",
                image_url: { url: params.imageDataUrl },
              },
            ],
          },
        ],
      }),
    });

    if (res.status === 403 || res.status === 402) {
      const text = await res.text();
      let recoveryUrl: string | undefined;
      try {
        const parsed = JSON.parse(text);
        recoveryUrl = parsed.recovery_url || parsed.error?.recovery_url;
      } catch {
        // ignore
      }
      return {
        ok: false,
        code: "NO_CREDITS",
        error:
          "Neon AI Gateway requires prepaid AI credits on your Neon account before vision OCR models can run. You can add credits in Neon Billing or use the Sample OCR Extract button for testing.",
        recoveryUrl,
      };
    }

    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        code: "EXTRACTION_FAILED",
        error: `AI Gateway returned ${res.status}: ${text.slice(0, 200)}`,
      };
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content?.trim() ?? "";
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        ok: false,
        code: "EXTRACTION_FAILED",
        error: "AI model did not return structured JSON.",
      };
    }

    const draft = JSON.parse(jsonMatch[0]) as ExtractedBlotterDraft;
    return { ok: true, draft, model };
  } catch (err) {
    return {
      ok: false,
      code: "EXTRACTION_FAILED",
      error: err instanceof Error ? err.message : "OCR extraction failed.",
    };
  }
}
