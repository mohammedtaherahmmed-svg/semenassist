# NVIDIA Morphology Image Screening (Experimental)

This integration adds an authenticated, server-side image-screening endpoint. It is separate from the Android on-device CASA video-analysis pipeline and does not change CASA metrics, tracking, calibration, or clinical reporting.

## Provider configuration

Set `NVIDIA_API_KEY` in the backend hosting provider's encrypted environment/secrets settings. Never add the key to source control, Expo public runtime configuration, Android app code, logs, or client requests.

The integration uses NVIDIA's hosted Chat Completions endpoint:

- Endpoint: `https://integrate.api.nvidia.com/v1/chat/completions`
- Model: `qwen/qwen4-35b-a3b`
- Input: JPEG, PNG, or WebP image
- Maximum upload: 8 MiB
- Request timeout: 60 seconds
- Per-user in-memory limit: 10 requests per rolling minute (per server instance)

NVIDIA trial/API inputs may be recorded under the provider's terms and privacy policy. Do not submit patient-identifiable or confidential images unless the applicable provider terms and organizational approvals explicitly permit it.

## API

Requires an authenticated SemenAssist session.

`POST /api/ai/morphology`

Send the raw image bytes as the request body with one of:

- `Content-Type: image/jpeg`
- `Content-Type: image/png`
- `Content-Type: image/webp`

If the Android content provider sends `application/octet-stream`, provide the actual format in `X-Image-Mime` (one of the supported image MIME types).

Successful response:

```json
{
  "ok": true,
  "engine": "nvidia-hosted-api",
  "model": "qwen/qwen4-35b-a3b",
  "elapsedMs": 1234,
  "result": {
    "candidateCount": 0,
    "candidates": [],
    "imageQuality": { "assessment": "uncertain", "issues": [] },
    "overallUncertainties": [],
    "disclaimer": "Research screening only; not a clinical diagnosis."
  },
  "clinicalStatus": "research-screening-only"
}
```

The response example is illustrative, not a model-performance claim.

## Safety and validation limits

- Output is exploratory visual screening only, not a diagnosis or WHO/Kruger morphology result.
- A still image cannot establish motility.
- Model output must be reviewed and benchmarked against annotated microscopy images by qualified reviewers before any clinical use.
- The endpoint does not persist the submitted image or provider response.
- Provider credentials are read only from the backend environment.
- CASA video analysis remains unchanged and independent.
