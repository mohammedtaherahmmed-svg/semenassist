const NVIDIA_CHAT_COMPLETIONS_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
export const NVIDIA_MORPHOLOGY_MODEL = "qwen/qwen4-35b-a3b";

export type SupportedImageMime = "image/jpeg" | "image/png" | "image/webp";

const ANALYSIS_PROMPT = `Analyze this microscopy image for research-screening purposes only.
Identify visible sperm-like candidates, but do not claim that a candidate is definitely a sperm cell unless the image clearly supports it.
Describe head, midpiece, and tail only when each structure is visible. Separate visible debris/artifacts from candidates when possible.
Do not infer motility from a still image. Do not provide a fertility diagnosis, clinical grade, or treatment recommendation.
If image quality or morphology is insufficient, say so explicitly. Never invent counts or structures.

Return a single JSON object with exactly these keys:
{
  "candidateCount": number | null,
  "candidates": [
    {
      "candidateId": string,
      "classification": "sperm_like_candidate" | "uncertain" | "artifact_or_debris",
      "head": string,
      "midpiece": string,
      "tail": string,
      "visibleFeatures": string[],
      "uncertainties": string[]
    }
  ],
  "imageQuality": {
    "assessment": "adequate" | "limited" | "poor" | "uncertain",
    "issues": string[]
  },
  "overallUncertainties": string[],
  "disclaimer": "Research screening only; not a clinical diagnosis."
}
Use null for candidateCount if a reliable count is not possible. Use empty arrays when no candidates can be described. JSON only.`;

type NvidiaChatResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
};

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => part && typeof part === "object" && "text" in part ? String(part.text ?? "") : "").join("\n");
  }
  return "";
}

export async function analyzeMicroscopyImageWithNvidia(
  image: Buffer,
  mimeType: SupportedImageMime,
): Promise<{ model: string; result: Record<string, unknown> }> {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw new Error("NVIDIA_API_KEY is not configured on the server");
  }

  const dataUrl = `data:${mimeType};base64,${image.toString("base64")}`;
  const response = await fetch(NVIDIA_CHAT_COMPLETIONS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      model: NVIDIA_MORPHOLOGY_MODEL,
      messages: [
        { role: "user", content: [
          { type: "text", text: ANALYSIS_PROMPT },
          { type: "image_url", image_url: { url: dataUrl } },
        ] },
      ],
      max_tokens: 1800,
      temperature: 0.1,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    // Do not return upstream response bodies; they may contain provider details.
    throw new Error(`NVIDIA API request failed with status ${response.status}`);
  }

  const payload = await response.json() as NvidiaChatResponse;
  const messageText = extractMessageText(payload.choices?.[0]?.message?.content);
  if (!messageText) {
    throw new Error("NVIDIA API returned an empty analysis");
  }

  let result: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(messageText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected a JSON object");
    }
    result = parsed as Record<string, unknown>;
  } catch {
    throw new Error("NVIDIA API returned an invalid structured response");
  }

  const isRecord = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const isBoundedString = (value: unknown, maxLength = 2_000): value is string =>
    typeof value === "string" && value.length <= maxLength;
  const isStringArray = (value: unknown, maxItems = 30): value is string[] =>
    Array.isArray(value) && value.length <= maxItems &&
    value.every((item) => isBoundedString(item, 500));
  const validClassifications = new Set([
    "sperm_like_candidate",
    "uncertain",
    "artifact_or_debris",
  ]);
  const validQualityAssessments = new Set(["adequate", "limited", "poor", "uncertain"]);

  const candidateCountValid =
    result.candidateCount === null ||
    (typeof result.candidateCount === "number" &&
      Number.isSafeInteger(result.candidateCount) &&
      result.candidateCount >= 0 &&
      result.candidateCount <= 10_000);
  const candidatesValid =
    Array.isArray(result.candidates) &&
    result.candidates.length <= 500 &&
    result.candidates.every((candidate) =>
      isRecord(candidate) &&
      isBoundedString(candidate.candidateId, 80) &&
      candidate.candidateId.trim().length > 0 &&
      typeof candidate.classification === "string" &&
      validClassifications.has(candidate.classification) &&
      isBoundedString(candidate.head) &&
      isBoundedString(candidate.midpiece) &&
      isBoundedString(candidate.tail) &&
      isStringArray(candidate.visibleFeatures) &&
      isStringArray(candidate.uncertainties)
    );
  const quality = result.imageQuality;
  const imageQualityValid =
    isRecord(quality) &&
    typeof quality.assessment === "string" &&
    validQualityAssessments.has(quality.assessment) &&
    isStringArray(quality.issues);
  const overallUncertaintiesValid = isStringArray(result.overallUncertainties);
  const disclaimerValid =
    isBoundedString(result.disclaimer, 300) &&
    result.disclaimer.toLowerCase().includes("research");

  if (
    !candidateCountValid ||
    !candidatesValid ||
    !imageQualityValid ||
    !overallUncertaintiesValid ||
    !disclaimerValid
  ) {
    throw new Error("NVIDIA API response did not match the expected morphology result");
  }

  return { model: NVIDIA_MORPHOLOGY_MODEL, result };
}
