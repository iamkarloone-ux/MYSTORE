export interface ReceiptVerificationInput {
  imageBuffer: Buffer;
  mimeType: string;
  expectedAmount: number;
  currencySymbol: string;
  paymentMethod: string;
  paymentInstructions?: string;
  model?: string;
}

export interface ReceiptVerificationResult {
  status: "validated" | "rejected" | "manual_review" | "unconfigured";
  is_valid_receipt: boolean;
  amount_matches: boolean;
  detected_amount: number | null;
  detected_currency: string;
  reference_number: string;
  payment_provider: string;
  sender_name: string;
  confidence: number;
  reason: string;
  model_used: string;
}

const DEFAULT_OPENROUTER_MODEL = "google/gemini-2.5-flash";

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

export async function verifyPaymentReceiptWithOpenRouter(
  input: ReceiptVerificationInput
): Promise<ReceiptVerificationResult> {
  const apiKey = String(process.env.OPENROUTER_API_KEY || "").trim();
  const model =
    String(input.model || process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL)
      .trim()
      .slice(0, 120) || DEFAULT_OPENROUTER_MODEL;

  if (!apiKey) {
    return {
      status: "unconfigured",
      is_valid_receipt: false,
      amount_matches: false,
      detected_amount: null,
      detected_currency: "",
      reference_number: "",
      payment_provider: "",
      sender_name: "",
      confidence: 0,
      reason:
        "AI receipt verification is waiting for OPENROUTER_API_KEY in server secrets. Receipt has been forwarded to Telegram for manual review.",
      model_used: model,
    };
  }

  const base64Image = input.imageBuffer.toString("base64");
  const dataUrl = `data:${input.mimeType};base64,${base64Image}`;

  const systemPrompt = [
    "You are a strict financial payment receipt verification engine.",
    "Analyze the uploaded image carefully to verify whether it is a genuine completed payment/transfer receipt.",
    "Check for: completed/successful payment status (reject pending/failed/cancelled/draft screenshots), exact amount transferred, currency, transaction reference ID, payment provider/app, and whether the image looks like a genuine receipt rather than an unrelated photo or edited blank template.",
    "Respond ONLY with a single raw JSON object with this exact shape:",
    "{",
    '  "is_valid_receipt": boolean,',
    '  "is_completed_payment": boolean,',
    '  "detected_amount": number | null,',
    '  "detected_currency": string,',
    '  "reference_number": string,',
    '  "payment_provider": string,',
    '  "sender_name": string,',
    '  "recipient_matches": boolean,',
    '  "confidence": number,',
    '  "reason": string',
    "}",
    "Rules:",
    "- detected_amount must be a plain number (e.g. 25 or 1250.50), or null if unreadable.",
    "- confidence is an integer from 0 to 100.",
    "- Be strict: if the amount is blurry, cropped out, or not a payment receipt, set is_valid_receipt=false and explain clearly in reason.",
  ].join("\n");

  const userPrompt = [
    `Expected order total: ${input.currencySymbol}${input.expectedAmount} (numeric: ${input.expectedAmount})`,
    `Client selected payment method: ${input.paymentMethod}`,
    input.paymentInstructions
      ? `Store payment receiver info (verify recipient matches if visible on receipt): ${input.paymentInstructions}`
      : "No specific receiver account provided; focus on verifying receipt authenticity, completed status, and exact payment amount.",
    "Return ONLY the JSON object.",
  ].join("\n");

  let lastError = "OpenRouter request failed";

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35000);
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
          model,
          temperature: 0,
          response_format: { type: "json_object" },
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
        let errDetail = rawText.slice(0, 220);
        try {
          const parsedErr = JSON.parse(rawText);
          errDetail = parsedErr?.error?.message || parsedErr?.message || errDetail;
        } catch (_) {}
        lastError = `OpenRouter HTTP ${response.status}: ${errDetail}`;
        if (response.status >= 500 || response.status === 429) {
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
          continue;
        }
        break;
      }

      const payload = JSON.parse(rawText);
      const content = payload?.choices?.[0]?.message?.content;
      const textContent = Array.isArray(content)
        ? content.map((c: any) => c?.text || "").join("\n")
        : String(content || "");

      const parsed = extractJsonObject(textContent);
      if (!parsed || typeof parsed !== "object") {
        lastError = "OpenRouter returned an unreadable verification format.";
        break;
      }

      const isValidReceipt = Boolean(parsed.is_valid_receipt);
      const isCompleted = parsed.is_completed_payment !== false;
      const detectedAmount = parseNumericAmount(parsed.detected_amount);
      const confidence = Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 0)));
      const detectedCurrency = String(parsed.detected_currency || "").trim().slice(0, 16);
      const referenceNumber = String(parsed.reference_number || "").trim().slice(0, 80);
      const paymentProvider = String(parsed.payment_provider || "").trim().slice(0, 60);
      const senderName = String(parsed.sender_name || "").trim().slice(0, 80);
      const aiReason = String(parsed.reason || "").trim().slice(0, 260);

      // Deterministic server-side numeric amount verification (allows tiny rounding tolerance of 0.01)
      const amountMatches =
        detectedAmount !== null &&
        input.expectedAmount > 0 &&
        detectedAmount >= input.expectedAmount - 0.01;

      if (!isValidReceipt || !isCompleted) {
        return {
          status: "rejected",
          is_valid_receipt: false,
          amount_matches: amountMatches,
          detected_amount: detectedAmount,
          detected_currency: detectedCurrency,
          reference_number: referenceNumber,
          payment_provider: paymentProvider,
          sender_name: senderName,
          confidence,
          reason:
            aiReason ||
            "Image could not be verified as a completed payment receipt. Forwarded to admin for review.",
          model_used: model,
        };
      }

      if (!amountMatches) {
        return {
          status: "rejected",
          is_valid_receipt: true,
          amount_matches: false,
          detected_amount: detectedAmount,
          detected_currency: detectedCurrency,
          reference_number: referenceNumber,
          payment_provider: paymentProvider,
          sender_name: senderName,
          confidence,
          reason:
            detectedAmount !== null
              ? `Amount mismatch: receipt shows ${detectedAmount}, but order total is ${input.currencySymbol}${input.expectedAmount}.`
              : "Could not read a valid payment amount from the receipt.",
          model_used: model,
        };
      }

      if (confidence < 70) {
        return {
          status: "manual_review",
          is_valid_receipt: true,
          amount_matches: true,
          detected_amount: detectedAmount,
          detected_currency: detectedCurrency,
          reference_number: referenceNumber,
          payment_provider: paymentProvider,
          sender_name: senderName,
          confidence,
          reason:
            aiReason ||
            `Receipt amount matched (${detectedAmount}) but visual confidence was low (${confidence}%). Queued for admin review.`,
          model_used: model,
        };
      }

      return {
        status: "validated",
        is_valid_receipt: true,
        amount_matches: true,
        detected_amount: detectedAmount,
        detected_currency: detectedCurrency,
        reference_number: referenceNumber,
        payment_provider: paymentProvider,
        sender_name: senderName,
        confidence,
        reason:
          aiReason ||
          `Verified completed payment of ${detectedCurrency || input.currencySymbol}${detectedAmount}.`,
        model_used: model,
      };
    } catch (err: any) {
      clearTimeout(timeout);
      lastError = err?.name === "AbortError" ? "AI receipt verification timed out." : (err?.message || lastError);
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  return {
    status: "manual_review",
    is_valid_receipt: false,
    amount_matches: false,
    detected_amount: null,
    detected_currency: "",
    reference_number: "",
    payment_provider: "",
    sender_name: "",
    confidence: 0,
    reason: `${lastError} Receipt forwarded to Telegram for manual admin review.`,
    model_used: model,
  };
}
