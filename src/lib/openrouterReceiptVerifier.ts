export interface ReceiptVerificationInput {
  imageBuffer: Buffer;
  mimeType: string;
  expectedAmount: number;
  currencySymbol: string;
  paymentMethod: string;
  paymentInstructions?: string;
  expectedGcashNumber?: string;
  expectedGcashName?: string;
  model?: string;
  fallbackModels?: string[];
}

export interface ReceiptVerificationResult {
  status: "validated" | "rejected" | "manual_review" | "unconfigured";
  is_valid_receipt: boolean;
  amount_matches: boolean;
  recipient_number_matches: boolean;
  detected_amount: number | null;
  detected_currency: string;
  reference_number: string;
  payment_provider: string;
  sender_name: string;
  recipient_name: string;
  recipient_number: string;
  confidence: number;
  reason: string;
  model_used: string;
}

export const DEFAULT_OPENROUTER_MODEL = "google/gemini-2.5-flash";

export const DEFAULT_OPENROUTER_FALLBACK_MODELS: string[] = [
  "google/gemini-2.5-flash",
  "openai/gpt-4o-mini",
  "qwen/qwen2.5-vl-72b-instruct",
  "meta-llama/llama-3.2-11b-vision-instruct:free",
  "google/gemini-2.0-flash-001",
];

function extractJsonObject(raw: string): any | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;

  // Strip optional markdown code fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch (_) {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch (_) {
        return null;
      }
    }
    return null;
  }
}

function parseNumericAmount(val: any): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^0-9.-]/g, "");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Normalizes Philippine mobile numbers (e.g. "+63 912 396 3204", "0912-396-3204", "639123963204")
 * to their canonical last-10-digits form ("9123963204") so formatting differences never cause false rejections.
 */
export function normalizeMobileNumberDigits(raw: any): string {
  const digits = String(raw || "").replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.length === 12 && digits.startsWith("639")) {
    return digits.slice(2); // "9123963204"
  }
  if (digits.length === 11 && digits.startsWith("09")) {
    return digits.slice(1); // "9123963204"
  }
  if (digits.length >= 10 && digits.startsWith("9")) {
    return digits.slice(0, 10);
  }
  return digits;
}

export function buildOrderedModelChain(primaryRaw?: string, fallbacksRaw?: string[]): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];

  const pushModel = (raw: any) => {
    if (typeof raw !== "string") return;
    for (const part of raw.split(/[\n,]+/)) {
      const m = part.trim().slice(0, 120);
      if (m && !seen.has(m)) {
        seen.add(m);
        chain.push(m);
      }
    }
  };

  pushModel(primaryRaw || process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL);
  if (Array.isArray(fallbacksRaw)) {
    for (const fb of fallbacksRaw) pushModel(fb);
  }
  if (process.env.OPENROUTER_FALLBACK_MODELS) {
    pushModel(process.env.OPENROUTER_FALLBACK_MODELS);
  }
  for (const def of DEFAULT_OPENROUTER_FALLBACK_MODELS) {
    pushModel(def);
  }

  return chain.slice(0, 10);
}

export async function verifyPaymentReceiptWithOpenRouter(
  input: ReceiptVerificationInput
): Promise<ReceiptVerificationResult> {
  const apiKey = String(process.env.OPENROUTER_API_KEY || "").trim();
  const modelChain = buildOrderedModelChain(input.model, input.fallbackModels);
  const primaryModel = modelChain[0] || DEFAULT_OPENROUTER_MODEL;

  const expectedCoreDigits = normalizeMobileNumberDigits(input.expectedGcashNumber);
  const isGcashSelected = input.paymentMethod.toLowerCase().includes("gcash");

  if (!apiKey) {
    return {
      status: "unconfigured",
      is_valid_receipt: false,
      amount_matches: false,
      recipient_number_matches: false,
      detected_amount: null,
      detected_currency: "",
      reference_number: "",
      payment_provider: "",
      sender_name: "",
      recipient_name: "",
      recipient_number: "",
      confidence: 0,
      reason:
        "AI receipt verification is waiting for OPENROUTER_API_KEY in server secrets. Receipt has been forwarded to Telegram for manual review.",
      model_used: primaryModel,
    };
  }

  const base64Image = input.imageBuffer.toString("base64");
  const dataUrl = `data:${input.mimeType};base64,${base64Image}`;

  const systemPrompt = [
    "You are a strict financial payment receipt verification engine specialized in GCash Express Send and digital transfer receipts.",
    "Analyze the uploaded image carefully to verify whether it is a genuine completed payment/transfer receipt.",
    "Check for:",
    "1. Completed/successful payment status (e.g. blue checkmark on GCash 'Express Send' with 'Sent via GCash', 'Total Amount Sent', and 'Ref No.'). Reject pending, failed, cancelled, or draft screenshots.",
    "2. Recipient phone number (`recipient_number`, e.g. '+63 912 396 3204' or '0912 396 3204') and displayed recipient name (`recipient_name`).",
    "   CRITICAL RULE ON RECIPIENT NAME: Do NOT validate, penalize, or reject based on `recipient_name`! Whether the name says 'KA•L A.', 'KAL•A.', 'Karl', 'Kar', or anything else at all, it is 100% acceptable and MUST NOT lower `confidence` or set `is_valid_receipt` to false. ONLY the recipient phone number digits (`recipient_number`) and the transfer amount (`detected_amount`) matter.",
    "3. Exact amount transferred (`detected_amount`), currency (`detected_currency`), and transaction reference number (`reference_number`, e.g. '1048 086 536835').",
    "Respond ONLY with a single raw JSON object with this exact shape:",
    "{",
    '  "is_valid_receipt": boolean,',
    '  "is_completed_payment": boolean,',
    '  "detected_amount": number | null,',
    '  "detected_currency": string,',
    '  "reference_number": string,',
    '  "payment_provider": string,',
    '  "sender_name": string,',
    '  "recipient_name": string,',
    '  "recipient_number": string,',
    '  "recipient_matches": boolean,',
    '  "confidence": number,',
    '  "reason": string',
    "}",
    "Rules:",
    "- detected_amount must be a plain number (e.g. 350 or 50), or null if unreadable.",
    "- recipient_number must contain the recipient's phone number shown on the receipt (e.g. '+63 912 396 3204'), or '' if not present.",
    "- recipient_name is informational only — extract whatever text is shown, and never reject or reduce confidence because of the name.",
    "- reference_number must contain the Ref No. digits/code shown on the receipt.",
    "- confidence is an integer from 0 to 100.",
  ].join("\n");

  const userPrompt = [
    `Expected order total: ${input.currencySymbol}${input.expectedAmount} (numeric: ${input.expectedAmount})`,
    `Client selected payment method: ${input.paymentMethod}`,
    input.expectedGcashNumber
      ? `Required Store GCash Receiver Number: ${input.expectedGcashNumber} (core digits: ${expectedCoreDigits}). Ignore the recipient name completely (any name like KA•L A., KAL•A., Karl, Kar, or anything else is fine — ONLY the phone number digits ${expectedCoreDigits} and amount ${input.expectedAmount} must match).`
      : "",
    input.paymentInstructions
      ? `Additional store payment instructions: ${input.paymentInstructions}`
      : "",
    "Return ONLY the JSON object.",
  ]
    .filter(Boolean)
    .join("\n");

  const errorLog: string[] = [];

  for (let modelIndex = 0; modelIndex < modelChain.length; modelIndex++) {
    const candidateModel = modelChain[modelIndex];
    const modelLabel =
      modelIndex === 0 ? candidateModel : `${candidateModel} (fallback #${modelIndex})`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 28000);

    try {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.APP_URL || "https://carx-store.local",
          "X-Title": "CarX Street Store Payment Verifier",
        },
        body: JSON.stringify({
          model: candidateModel,
          temperature: 0,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: userPrompt },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
      });

      clearTimeout(timeout);

      const rawText = await response.text();
      if (!response.ok) {
        let errDetail = rawText.slice(0, 160);
        try {
          const parsedErr = JSON.parse(rawText);
          errDetail = parsedErr?.error?.message || parsedErr?.message || errDetail;
        } catch (_) {}
        errorLog.push(`${candidateModel} -> HTTP ${response.status} (${errDetail})`);
        console.warn(
          `[OpenRouter Receipt Verifier] Model '${candidateModel}' failed with HTTP ${response.status}: ${errDetail}. Trying next fallback model...`
        );
        continue;
      }

      const payload = JSON.parse(rawText);
      const content = payload?.choices?.[0]?.message?.content;
      const textContent = Array.isArray(content)
        ? content.map((c: any) => c?.text || "").join("\n")
        : String(content || "");

      const parsed = extractJsonObject(textContent);
      if (!parsed || typeof parsed !== "object") {
        errorLog.push(`${candidateModel} -> Unparseable JSON response`);
        console.warn(
          `[OpenRouter Receipt Verifier] Model '${candidateModel}' returned non-JSON output. Trying next fallback model...`
        );
        continue;
      }

      const isValidReceipt = Boolean(parsed.is_valid_receipt);
      const isCompleted = parsed.is_completed_payment !== false;
      const detectedAmount = parseNumericAmount(parsed.detected_amount);
      const confidence = Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 0)));
      const detectedCurrency = String(parsed.detected_currency || "").trim().slice(0, 16);
      const referenceNumber = String(parsed.reference_number || "").trim().slice(0, 80);
      const paymentProvider = String(parsed.payment_provider || "").trim().slice(0, 60);
      const senderName = String(parsed.sender_name || "").trim().slice(0, 80);
      const recipientName = String(parsed.recipient_name || "").trim().slice(0, 80);
      const recipientNumber = String(parsed.recipient_number || "").trim().slice(0, 60);
      const aiReason = String(parsed.reason || "").trim().slice(0, 260);

      // Deterministic server-side numeric amount verification
      const amountMatches =
        detectedAmount !== null &&
        input.expectedAmount > 0 &&
        detectedAmount >= input.expectedAmount - 0.01;

      // Deterministic server-side GCash recipient phone number verification
      const detectedCoreDigits = normalizeMobileNumberDigits(recipientNumber);
      const isGcashReceipt =
        isGcashSelected ||
        paymentProvider.toLowerCase().includes("gcash") ||
        Boolean(detectedCoreDigits);

      const recipientNumberMatches =
        !expectedCoreDigits || !isGcashReceipt
          ? true
          : Boolean(detectedCoreDigits && detectedCoreDigits === expectedCoreDigits);

      if (!isValidReceipt || !isCompleted) {
        return {
          status: "rejected",
          is_valid_receipt: false,
          amount_matches: amountMatches,
          recipient_number_matches: recipientNumberMatches,
          detected_amount: detectedAmount,
          detected_currency: detectedCurrency,
          reference_number: referenceNumber,
          payment_provider: paymentProvider,
          sender_name: senderName,
          recipient_name: recipientName,
          recipient_number: recipientNumber,
          confidence,
          reason:
            aiReason ||
            "Image could not be verified as a completed payment receipt. Forwarded to admin for review.",
          model_used: modelLabel,
        };
      }

      if (!recipientNumberMatches) {
        return {
          status: "rejected",
          is_valid_receipt: true,
          amount_matches: amountMatches,
          recipient_number_matches: false,
          detected_amount: detectedAmount,
          detected_currency: detectedCurrency,
          reference_number: referenceNumber,
          payment_provider: paymentProvider,
          sender_name: senderName,
          recipient_name: recipientName,
          recipient_number: recipientNumber,
          confidence,
          reason: recipientNumber
            ? `Recipient number mismatch: receipt was sent to '${recipientNumber}' (${recipientName || "Unknown"}), but must be sent to ${input.expectedGcashNumber} (${input.expectedGcashName || "KA•L A."}).`
            : `Could not verify the recipient GCash number (${input.expectedGcashNumber}) on the uploaded receipt.`,
          model_used: modelLabel,
        };
      }

      if (!amountMatches) {
        return {
          status: "rejected",
          is_valid_receipt: true,
          amount_matches: false,
          recipient_number_matches: true,
          detected_amount: detectedAmount,
          detected_currency: detectedCurrency,
          reference_number: referenceNumber,
          payment_provider: paymentProvider,
          sender_name: senderName,
          recipient_name: recipientName,
          recipient_number: recipientNumber,
          confidence,
          reason:
            detectedAmount !== null
              ? `Amount mismatch: receipt shows ${detectedAmount}, but order total is ${input.currencySymbol}${input.expectedAmount}.`
              : "Could not read a valid payment amount from the receipt.",
          model_used: modelLabel,
        };
      }

      if (confidence < 70) {
        return {
          status: "manual_review",
          is_valid_receipt: true,
          amount_matches: true,
          recipient_number_matches: true,
          detected_amount: detectedAmount,
          detected_currency: detectedCurrency,
          reference_number: referenceNumber,
          payment_provider: paymentProvider,
          sender_name: senderName,
          recipient_name: recipientName,
          recipient_number: recipientNumber,
          confidence,
          reason:
            aiReason ||
            `Receipt amount and number matched (${detectedAmount} to ${recipientNumber}) but visual confidence was low (${confidence}%). Queued for admin review.`,
          model_used: modelLabel,
        };
      }

      return {
        status: "validated",
        is_valid_receipt: true,
        amount_matches: true,
        recipient_number_matches: true,
        detected_amount: detectedAmount,
        detected_currency: detectedCurrency,
        reference_number: referenceNumber,
        payment_provider: paymentProvider,
        sender_name: senderName,
        recipient_name: recipientName,
        recipient_number: recipientNumber,
        confidence,
        reason:
          aiReason ||
          `Verified completed payment of ${detectedCurrency || input.currencySymbol}${detectedAmount} sent to ${recipientNumber || input.expectedGcashNumber || "store account"}${recipientName ? ` (${recipientName})` : ""}.`,
        model_used: modelLabel,
      };
    } catch (err: any) {
      clearTimeout(timeout);
      const errMsg =
        err?.name === "AbortError" ? "Timed out" : err?.message || "Request error";
      errorLog.push(`${candidateModel} -> ${errMsg}`);
      console.warn(
        `[OpenRouter Receipt Verifier] Model '${candidateModel}' error (${errMsg}). Trying next fallback model...`
      );
    }
  }

  return {
    status: "manual_review",
    is_valid_receipt: false,
    amount_matches: false,
    recipient_number_matches: false,
    detected_amount: null,
    detected_currency: "",
    reference_number: "",
    payment_provider: "",
    sender_name: "",
    recipient_name: "",
    recipient_number: "",
    confidence: 0,
    reason: `All ${modelChain.length} configured AI models failed (${errorLog.slice(0, 3).join("; ")}). Receipt forwarded to Telegram for manual admin review.`,
    model_used: `${primaryModel} (+${Math.max(0, modelChain.length - 1)} fallbacks)`,
  };
}
