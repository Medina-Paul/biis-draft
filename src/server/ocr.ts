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

const OCR_SYSTEM_PROMPT = `You extract handwritten or printed Barangay Malamig (Mandaluyong City) blotter form fields into strict JSON.
Return ONLY a JSON object (no markdown fences) with any of these optional string keys:
logbookRef, dateFiled (YYYY-MM-DD), complainantName, age, sex ("Male"|"Female"), civilStatus ("Single"|"Married"|"Widowed"|"Separated"), complainantStreet, complainantHouseUnit, complainantContact (09XX-XXX-XXXX), respondentName, respondentStreet, respondentHouseUnit, respondentContact, incidentDate (YYYY-MM-DD), incidentTime (HH:MM 24h), placeStreet, placeHouseUnit, locationZone, natureOfComplaint, statementOfComplaint.
Prefer natureOfComplaint from: ${COMPLAINT_CATEGORIES.join(", ")}.
Prefer locationZone from: ${MALAMIG_ZONES.map((z) => z.name).join(", ")}.
If a checkbox is marked with X or a checkmark, extract that selected value.
Never invent facts not visible in the image.`;

async function extractWithGeminiDirect(
  apiKey: string,
  imageDataUrl: string
): Promise<
  | { ok: true; draft: ExtractedBlotterDraft; model: string }
  | { ok: false; code: "EXTRACTION_FAILED"; error: string }
> {
  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    return {
      ok: false,
      code: "EXTRACTION_FAILED",
      error: "Invalid image format. Please upload a PNG, JPG, or WEBP photo.",
    };
  }
  const mimeType = match[1];
  const base64Data = match[2];

  const preferred = process.env.GEMINI_OCR_MODEL?.trim();
  const candidates = Array.from(
    new Set([
      ...(preferred ? [preferred] : []),
      "gemini-3-flash-preview",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ])
  );

  let lastError = "Gemini OCR extraction failed.";

  for (const model of candidates) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const supportsMinimalThinking =
        model.includes("3-flash") || model.includes("3.5-flash");

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          system_instruction: { parts: [{ text: OCR_SYSTEM_PROMPT }] },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: "Carefully transcribe all visible handwritten or printed Barangay Malamig blotter form fields (including checked/circled checkboxes) from this image into a single JSON object.",
                },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
            ...(supportsMinimalThinking
              ? { thinkingConfig: { thinkingLevel: "minimal" } }
              : {}),
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        lastError = `${model} returned ${res.status}: ${errText.slice(0, 220)}`;
        // Fall back to next model on transient overload, rate-limit, or unavailable model
        if ([404, 429, 500, 502, 503, 504].includes(res.status)) {
          continue;
        }
        return { ok: false, code: "EXTRACTION_FAILED", error: lastError };
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawContent =
        data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
      const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        lastError = `${model} did not return structured JSON for this image.`;
        continue;
      }

      const draft = JSON.parse(jsonMatch[0]) as ExtractedBlotterDraft;
      return { ok: true, draft, model: `google/${model}` };
    } catch (err) {
      lastError = err instanceof Error ? err.message : `${model} extraction failed.`;
    }
  }

  return { ok: false, code: "EXTRACTION_FAILED", error: lastError };
}

export async function extractBlotterWithNeonAi(params: {
  imageDataUrl: string;
}): Promise<
  | { ok: true; draft: ExtractedBlotterDraft; model: string }
  | {
      ok: false;
      code: "NOT_CONFIGURED" | "NO_CREDITS" | "EXTRACTION_FAILED";
      error: string;
      recoveryUrl?: string;
    }
> {
  // Prefer direct Google Gemini Vision API when GEMINI_API_KEY is configured
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return extractWithGeminiDirect(geminiKey, params.imageDataUrl);
  }

  // Fallback to Neon AI Gateway
  const baseUrl = process.env.NEON_AI_GATEWAY_BASE_URL;
  const token = process.env.NEON_AI_GATEWAY_TOKEN;

  if (!baseUrl || !token) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      error: "Neither GEMINI_API_KEY nor Neon AI Gateway is configured.",
    };
  }

  const model = process.env.NEON_OCR_MODEL || "gemini-2.5-flash";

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
          { role: "system", content: OCR_SYSTEM_PROMPT },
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
          "Neon AI Gateway requires prepaid AI credits on your Neon account before vision OCR models can run. You can add credits in Neon Billing or use the Sample OCR Fill button for testing.",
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
